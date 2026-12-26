import type { Result } from "../panel-contract.ts";

declare global {
  interface Window {
    bubble: { text(): Promise<Result<string>>; ready(): Promise<unknown> };
  }
}

const query = new URLSearchParams(location.search);
document.body.classList.toggle("below", query.get("side") === "below");
document.querySelector<HTMLElement>("#tail")!.style.left = `${Number(query.get("tail"))}px`;

const answer = await window.bubble.text();
if (answer.ok) {
  document.querySelector("#text")!.textContent = answer.data;
  await window.bubble.ready();
}
