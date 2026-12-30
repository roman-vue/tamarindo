import type { AiClient, AiPlan, PanelBridge, PanelTexts, Result } from "../panel-contract.ts";
import { describeClient, describeLastUse, describeTest } from "./ai-text.ts";

export interface AiViewOptions {
  elements: {
    home: HTMLElement;
    list: HTMLElement;
    lastUsed: HTMLElement;
    changeToken: HTMLButtonElement;
    confirm: HTMLElement;
    confirmTitle: HTMLElement;
    confirmText: HTMLElement;
    /** Everything about the commands. A change of token has none. */
    details: HTMLElement;
    commands: HTMLElement;
    tokenFile: HTMLElement;
    accept: HTMLButtonElement;
    cancel: HTMLButtonElement;
    steps: HTMLElement;
    stepsTitle: HTMLElement;
    stepsExisting: HTMLElement;
    stepList: HTMLElement;
    leaveSteps: HTMLButtonElement;
  };
  panel: PanelBridge;
  /** The language may change while the panel is open. */
  locale(): string;
  texts: PanelTexts;
  /** Waits for an action and shows its error. Null if it failed. */
  run<T>(
    button: HTMLButtonElement,
    action: Promise<Result<T>>,
  ): Promise<{ ok: true; data: T } | null>;
  showMessage(text: string): void;
}

export type AiView = ReturnType<typeof createAiView>;

/** Connects the AI programs. Nothing changes before the user sees it and says yes. */
export function createAiView(options: AiViewOptions) {
  const { elements, panel, locale, texts, run, showMessage } = options;
  const { home, confirm, steps, accept, changeToken } = elements;
  /** What runs with the yes. */
  let onAccept: (() => Promise<void>) | null = null;
  /** Where the focus goes back. */
  let origin: HTMLElement | null = null;

  accept.addEventListener("click", () => void onAccept?.());
  elements.cancel.addEventListener("click", goHome);
  elements.leaveSteps.addEventListener("click", goHome);
  changeToken.addEventListener("click", () => {
    origin = changeToken;
    ask({ title: texts.aiChangeTitle, text: texts.aiChangeText, accept: texts.aiChangeToken });
    onAccept = async () => {
      if (!(await run(accept, panel.changeAiToken()))) return;
      await finish(texts.aiTokenChanged);
    };
  });

  function showOnly(visible: HTMLElement): void {
    for (const part of [home, confirm, steps]) part.hidden = part !== visible;
  }

  function goHome(): void {
    onAccept = null;
    showOnly(home);
    (origin?.isConnected ? origin : changeToken).focus();
  }

  async function finish(message: string): Promise<void> {
    await refresh();
    goHome();
    showMessage(message);
  }

  function ask(question: { title: string; text: string; accept: string; plan?: AiPlan }): void {
    const { plan } = question;
    elements.confirmTitle.textContent = question.title;
    elements.confirmText.textContent = question.text;
    elements.confirmText.hidden = question.text === "";
    accept.textContent = question.accept;
    elements.details.hidden = !plan;
    if (plan) {
      elements.commands.replaceChildren(...plan.commands.map(createCode));
      elements.tokenFile.textContent = plan.tokenFile;
      elements.tokenFile.parentElement!.hidden = plan.action === "disconnect";
    }
    showOnly(confirm);
    // Enter must not say yes by accident.
    elements.cancel.focus();
  }

  async function change(
    button: HTMLButtonElement,
    client: AiClient,
    action: AiPlan["action"],
  ): Promise<void> {
    origin = button;
    const planned = await run(button, panel.planAi({ client: client.id, action }));
    if (!planned) return;
    const plan = planned.data;
    ask({ ...describePlan(plan), plan });
    onAccept = async () => {
      onAccept = null;
      const done = await run(accept, panel.confirmAi(plan.id));
      if (done) {
        const text = action === "connect" ? texts.aiConnected : texts.aiDisconnected;
        await finish(text.replace("{client}", () => client.name));
        return;
      }
      // What was on the screen may not be true any more. The error stays visible.
      await refresh(false);
      goHome();
    };
  }

  function describePlan({ clientName, action, replaces, connectionName, current }: AiPlan) {
    const write = (text: string) => text.replace("{client}", () => clientName);
    const existing = replaces
      ? `${write(texts.aiAlreadyThere).replace("{name}", () => connectionName)} ${current ?? ""}`.trim()
      : "";
    if (action === "disconnect") {
      return { title: write(texts.aiDisconnectTitle), text: existing, accept: texts.aiDisconnect };
    }
    return replaces
      ? { title: texts.aiReplaceTitle, text: existing, accept: texts.aiReplace }
      : { title: write(texts.aiConnectTitle), text: "", accept: texts.aiConnect };
  }

  async function test(button: HTMLButtonElement, client: AiClient): Promise<void> {
    const testing = run(button, panel.testAi(client.id));
    // After run, which clears the last message.
    showMessage(texts.aiChecking);
    const result = await testing;
    if (result) showMessage(describeTest(result.data, client.name, texts));
  }

  async function openSteps(button: HTMLButtonElement, client: AiClient): Promise<void> {
    origin = button;
    const loaded = await run(button, panel.aiSteps(client.id));
    if (!loaded) return;
    elements.stepsTitle.textContent = `${texts.aiStepsTitle} ${client.name}`;
    elements.stepsExisting.hidden = client.connection !== "found";
    elements.stepList.replaceChildren(
      ...loaded.data.map(({ text, code }, position) => {
        const item = document.createElement("li");
        const label = document.createElement("p");
        label.textContent = texts[text];
        item.append(label);
        if (code !== null) {
          const copy = createButton(texts.copy, async () => {
            const step = { client: client.id, step: position };
            if (await run(copy, panel.copyAiStep(step))) showMessage(texts.copied);
          });
          item.append(createCode(code), copy);
        }
        return item;
      }),
    );
    showOnly(steps);
    elements.leaveSteps.focus();
  }

  function createClient(client: AiClient): HTMLLIElement {
    const { installed, canConnect, connection } = client;
    const item = document.createElement("li");
    const title = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = client.name;
    title.append(name, ` · ${describeClient(client, texts)}`);
    const actions = document.createElement("div");
    actions.className = "actions";
    const add = (text: string, action: (button: HTMLButtonElement) => unknown) => {
      const button = createButton(text, () => action(button));
      button.setAttribute("aria-label", `${text}: ${client.name}`);
      actions.append(button);
    };
    const connects = canConnect && connection !== "unknown";
    if (connects && connection !== "working") {
      const text = connection === "none" ? texts.aiConnect : texts.aiReplace;
      add(text, (button) => change(button, client, "connect"));
    }
    if (!connects) add(texts.aiSteps, (button) => openSteps(button, client));
    if (installed && connection !== "none") add(texts.aiTest, (button) => test(button, client));
    if (connects && connection !== "none") {
      add(texts.aiDisconnect, (button) => change(button, client, "disconnect"));
    }
    item.append(title, actions);
    return item;
  }

  function createButton(text: string, action: () => unknown): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "small";
    button.textContent = text;
    button.addEventListener("click", () => void action());
    return button;
  }

  function createCode(text: string): HTMLPreElement {
    const code = document.createElement("pre");
    code.textContent = text;
    return code;
  }

  /** Asks each program again, which takes a moment. */
  async function refresh(showErrors = true): Promise<void> {
    const loaded = await panel.loadAi();
    if (loaded.ok) elements.list.replaceChildren(...loaded.data.map(createClient));
    else if (showErrors) showMessage(loaded.error);
  }

  return {
    async open(): Promise<void> {
      onAccept = null;
      showOnly(home);
      const checking = document.createElement("li");
      checking.textContent = texts.aiChecking;
      elements.list.replaceChildren(checking);
      await refresh();
    },
    writeLastUse(usedAt: string | null): void {
      elements.lastUsed.textContent = describeLastUse(usedAt, new Date(), locale(), texts);
    },
    /** Leaves the question or the steps. True if there was one. */
    cancelEditing(): boolean {
      if (home.hidden === false) return false;
      goHome();
      return true;
    },
  };
}
