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
    testSteps: HTMLButtonElement;
    /** When none of the programs is installed. */
    none: HTMLElement;
    lookAgain: HTMLButtonElement;
    result: HTMLElement;
    resultTitle: HTMLElement;
    resultText: HTMLElement;
    tryIt: HTMLElement;
    tryText: HTMLElement;
    resultActions: HTMLElement;
    testAgain: HTMLButtonElement;
    seeList: HTMLButtonElement;
    done: HTMLButtonElement;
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
  /** The user finished, so the panel goes back to its start. */
  leave(): void;
}

export type AiView = ReturnType<typeof createAiView>;

/**
 * The assistant to connect the AI programs: choose, confirm and test. Nothing changes
 * before the user sees it and says yes.
 */
export function createAiView(options: AiViewOptions) {
  const { elements, panel, locale, texts, run, showMessage, leave } = options;
  const { home, confirm, steps, result, accept, changeToken } = elements;
  /** What runs with the yes. */
  let onAccept: (() => Promise<void>) | null = null;
  /** Where the focus goes back. */
  let origin: HTMLElement | null = null;
  /** The one of the steps or the result. */
  let current: AiClient | null = null;
  /** Changes with each step, so a late answer does not move the user. */
  let step = 0;

  accept.addEventListener("click", () => void onAccept?.());
  elements.cancel.addEventListener("click", goHome);
  elements.leaveSteps.addEventListener("click", goHome);
  elements.lookAgain.addEventListener("click", () => void lookAgain());
  for (const button of [elements.testSteps, elements.testAgain]) {
    button.addEventListener("click", () => void (current && test(current)));
  }
  elements.seeList.addEventListener("click", leaveResult);
  elements.done.addEventListener("click", leave);
  changeToken.addEventListener("click", () => {
    origin = changeToken;
    step++;
    ask({ title: texts.aiChangeTitle, text: texts.aiChangeText, accept: texts.aiChangeToken });
    onAccept = async () => {
      if (!(await run(accept, panel.changeAiToken()))) return;
      await finish(texts.aiTokenChanged);
    };
  });

  function showOnly(visible: HTMLElement): void {
    for (const part of [home, confirm, steps, result]) part.hidden = part !== visible;
  }

  function goHome(): void {
    onAccept = null;
    step++;
    showOnly(home);
    (origin?.isConnected ? origin : changeToken).focus();
  }

  /** What the list said may have changed with the new connection. */
  function leaveResult(): void {
    goHome();
    void look();
    changeToken.focus();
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
    const asked = ++step;
    const planned = await run(button, panel.planAi({ client: client.id, action }));
    if (!planned || asked !== step) return;
    const plan = planned.data;
    ask({ ...describePlan(plan), plan });
    onAccept = async () => {
      onAccept = null;
      const done = await run(accept, panel.confirmAi(plan.id));
      if (asked !== step) {
        // The user left, but the command had started.
        await refresh(false);
        return;
      }
      if (done) {
        if (action === "connect") await test(client);
        else await finish(texts.aiDisconnected.replace("{client}", () => client.name));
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

  /** The last step of the assistant, also from the list. */
  async function test(client: AiClient): Promise<void> {
    current = client;
    const id = ++step;
    showMessage("");
    elements.resultTitle.textContent = texts.aiTesting.replace("{client}", () => client.name);
    for (const part of [elements.resultText, elements.tryIt, elements.resultActions]) {
      part.hidden = true;
    }
    showOnly(result);
    const tested = await panel.testAi(client.id);
    if (id !== step) return;
    if (!tested.ok) {
      await refresh(false);
      goHome();
      showMessage(tested.error);
      return;
    }
    const { title, text, tryIt } = describeTest(tested.data, client.name, texts);
    elements.resultTitle.textContent = title;
    elements.resultText.textContent = text;
    elements.resultText.hidden = false;
    elements.tryText.textContent = tryIt ?? "";
    elements.tryIt.hidden = tryIt === null;
    // After an answer that is right, there is nothing to repeat.
    elements.testAgain.hidden = tested.data.client === "connected" && tested.data.tools !== null;
    elements.resultActions.hidden = false;
    (elements.testAgain.hidden || tryIt !== null ? elements.done : elements.testAgain).focus();
  }

  async function openSteps(button: HTMLButtonElement, client: AiClient): Promise<void> {
    origin = button;
    const asked = ++step;
    const loaded = await run(button, panel.aiSteps(client.id));
    if (!loaded || asked !== step) return;
    current = client;
    elements.stepsTitle.textContent = `${texts.aiStepsTitle} ${client.name}`;
    elements.testSteps.hidden = !client.installed;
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
    if (installed && connection !== "none") {
      add(texts.aiTest, (button) => {
        origin = button;
        return test(client);
      });
    }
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
    if (loaded.ok) {
      elements.list.replaceChildren(...loaded.data.map(createClient));
      elements.none.hidden = loaded.data.some(({ installed }) => installed);
    } else if (showErrors) {
      showMessage(loaded.error);
    }
  }

  async function look(): Promise<void> {
    const checking = document.createElement("li");
    checking.textContent = texts.aiChecking;
    elements.list.replaceChildren(checking);
    elements.none.hidden = true;
    await refresh();
  }

  async function lookAgain(): Promise<void> {
    await look();
    if (!elements.none.hidden) elements.lookAgain.focus();
    else elements.list.querySelector("button")?.focus();
  }

  return {
    async open(): Promise<void> {
      onAccept = null;
      step++;
      showOnly(home);
      await look();
    },
    writeLastUse(usedAt: string | null): void {
      elements.lastUsed.textContent = describeLastUse(usedAt, new Date(), locale(), texts);
    },
    /** Leaves the question or the steps. True if there was one. */
    cancelEditing(): boolean {
      if (home.hidden === false) return false;
      if (result.hidden) goHome();
      else leaveResult();
      return true;
    },
  };
}
