const $ = (id) => document.getElementById(id);
const LABEL = { guilty: "유죄", innocent: "무죄" };
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let cases = [];
let current = null;
let sort = "new";
let busy = false;
let landed = false; // 들어오자마자 주소를 바꾸면 방문 한 번이 조회수 두 번으로 잡힌다. 첫 사건은 주소를 그대로 둔다.

// 브라우저에 남겨 두는 기록. 저장이 막힌 브라우저에서는 창을 닫을 때까지만 기억한다.
function load(name) {
  try { return JSON.parse(localStorage.getItem(name)) || {}; } catch { return {}; }
}
function save(name, value) {
  try { localStorage.setItem(name, JSON.stringify(value)); } catch {}
}

// 이 브라우저에서 찍은 도장. 로그인이 없어서 한 사건에 한 번만 찍게 막는 데 쓴다.
const votes = load("trial.votes");
function rememberVote(id, verdict) {
  votes[id] = verdict;
  save("trial.votes", votes);
}

// 이 브라우저에서 올린 사건의 취하 열쇠. 버튼을 보여 줄지만 정하고, 맞는 열쇠인지는 서버가 확인한다.
const keys = load("trial.keys");

// 같은 IP에서 표를 다 써서 더 찍을 수 없는 사건. 결과만 보고 넘어가게 한다.
const usedUp = new Set();
const settled = (c) => Boolean(votes[c.id]) || usedUp.has(c.id);

const total = (c) => c.guilty + c.innocent;
const caseNo = (c) => `${new Date(c.created_at).getFullYear()}사소${c.id}`;
function caseDate(c) {
  const d = new Date(c.created_at);
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* 사건 기록 */

function showCase(c) {
  current = c;
  $("blank").hidden = true;
  $("paper").hidden = false;
  $("side").hidden = false;
  $("withdraw").hidden = !keys[c.id];
  $("caseNo").textContent = caseNo(c);
  $("caseDate").textContent = caseDate(c);
  $("caseTitle").textContent = c.title;
  $("caseStory").textContent = c.story;
  $("spot").querySelector("svg")?.remove();
  if (votes[c.id]) $("spot").append(inkMark(votes[c.id], c));
  $("notice").textContent = "";
  showTally();
  showControls();
  drawList();
  if (landed) history.replaceState(null, "", `?case=${c.id}`);
  landed = true;
}

function showBlank(message) {
  current = null;
  $("blank").textContent = message;
  $("blank").hidden = false;
  for (const id of ["paper", "stamps", "after", "side"]) $(id).hidden = true;
}

function showControls() {
  $("stamps").hidden = settled(current);
  $("after").hidden = !settled(current);
  $("next").textContent = nextCase() ? "다음 사건" : "나도 고소하기";
}

function showTally() {
  const box = $("tally");
  if (!settled(current)) {
    const n = total(current);
    box.replaceChildren(
      el("p", "lead", "판결해 주세요"),
      el("p", "count", n ? `${n}명이 도장을 찍었습니다. 결과는 찍은 뒤에 보입니다.` : "아직 아무도 판결하지 않았습니다."),
    );
    return;
  }
  const { guilty, innocent } = current;
  const percent = Math.round((Math.max(guilty, innocent) / Math.max(total(current), 1)) * 100);
  const lead = guilty === innocent ? "반반으로 갈렸습니다" : `${guilty > innocent ? "유죄" : "무죄"} ${percent}%`;
  const bar = el("div", "bar");
  for (const side of ["guilty", "innocent"]) {
    if (!current[side]) continue;
    const part = el("i", side);
    part.style.flexGrow = current[side];
    bar.append(part);
  }
  box.replaceChildren(el("p", "lead", lead), bar, el("p", "count", `유죄 ${guilty}표, 무죄 ${innocent}표`));
}

// 종이에 남는 도장 자국. 사건마다 기울기가 조금씩 다르다.
function inkMark(verdict, c) {
  const box = document.createElement("div");
  box.innerHTML = `
    <svg class="mark ${verdict}" viewBox="0 0 200 200" role="img" aria-label="${LABEL[verdict]} 도장">
      <defs><filter id="ink" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="3" seed="${c.id % 50}" result="n"/>
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -6 4.7" result="holes"/>
        <feComposite in="SourceGraphic" in2="holes" operator="in"/>
      </filter></defs>
      <g filter="url(#ink)">
        <circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" stroke-width="9"/>
        <circle cx="100" cy="100" r="79" fill="none" stroke="currentColor" stroke-width="2.5"/>
        <text x="100" y="58" class="small">사소한 재판</text>
        <text x="100" y="124" class="big">${LABEL[verdict]}</text>
        <text x="100" y="156" class="small">재판장 인</text>
      </g>
    </svg>`;
  const mark = box.querySelector("svg");
  mark.style.rotate = `${((c.id * 37) % 25) - 16}deg`;
  return mark;
}

/* 도장 찍기 */

// 도장이 종이까지 날아가 찍힌다. onHit은 종이에 닿는 순간 불린다.
async function pressStamp(button, onHit) {
  if (calm.matches) return onHit();
  const from = button.getBoundingClientRect();
  const spot = $("spot").getBoundingClientRect();
  const flying = button.querySelector("svg").cloneNode(true);
  flying.classList.add("flying", button.dataset.verdict);
  Object.assign(flying.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.append(flying);
  button.style.visibility = "hidden";

  const dx = spot.left + spot.width / 2 - (from.left + from.width / 2);
  const dy = spot.top + spot.height * 0.75 - from.bottom;
  const at = (lift, scale) => `translate(${dx}px, ${dy - lift}px) scale(${scale})`;
  await flying.animate(
    [{ transform: "none" }, { transform: at(70, 1.08), offset: 0.7, easing: "ease-in" }, { transform: at(0, 1) }],
    { duration: 420, easing: "ease-out", fill: "forwards" },
  ).finished;
  onHit();
  $("paper").animate(
    [{ transform: "none" }, { transform: "translateY(5px) rotate(.4deg)" }, { transform: "none" }],
    { duration: 180, easing: "ease-out" },
  );
  await flying.animate(
    [{ transform: at(0, 1), opacity: 1 }, { transform: at(0, 1), opacity: 1, offset: 0.3 }, { transform: at(90, 1.05), opacity: 0 }],
    { duration: 420, easing: "ease-in", fill: "forwards" },
  ).finished;
  flying.remove();
}

async function vote(button) {
  if (busy) return;
  busy = true;
  const c = current;
  const verdict = button.dataset.verdict;
  $("notice").textContent = "";
  // 표가 저장되면 바로 기억한다. 도장이 움직이는 사이에 창을 닫아도 두 번 찍을 수 없다.
  const sending = court.vote(c.id, verdict).then((result) => {
    if (result) rememberVote(c.id, verdict);
    return { result };
  }, (error) => ({ error }));
  await pressStamp(button, () => $("spot").append(inkMark(verdict, c)));
  const { result, error } = await sending;
  button.style.visibility = "";
  busy = false;

  if (!result) {
    $("spot").querySelector("svg")?.remove();
    if (error?.limited) {
      usedUp.add(c.id);
      showTally();
      showControls();
      $("notice").textContent = "같은 와이파이나 통신망에서 이 사건에 찍을 수 있는 도장 5개를 모두 썼습니다.";
    } else {
      $("notice").textContent = error ? "도장이 전해지지 않았습니다. 다시 한 번 찍어 주세요." : "이 사건은 내려갔습니다. 대장에서 다른 사건을 골라 주세요.";
    }
    return;
  }
  Object.assign(c, result);
  showTally();
  showControls();
  drawList();
  $("next").focus({ preventScroll: true }); // 찍은 도장이 사라지므로 키보드 위치를 옮겨 준다.
}

// 번호 순서로 다음 사건. 이미 찍은 사건은 건너뛰고, 끝까지 갔으면 앞에 남은 사건으로 돌아온다.
function nextCase() {
  const left = cases.filter((c) => !settled(c) && c !== current).sort((a, b) => a.id - b.id);
  return left.find((c) => c.id > current.id) || left[0];
}

async function goNext() {
  const next = nextCase();
  if (!next) return openFile();
  if (busy) return;
  busy = true;
  if (!calm.matches) {
    await $("paper").animate(
      [{ transform: "none", opacity: 1 }, { transform: "translateX(-60%) rotate(-7deg)", opacity: 0 }],
      { duration: 220, easing: "ease-in" },
    ).finished;
  }
  showCase(next);
  busy = false;
}

/* 사건 대장 */

function drawList() {
  const rows = $("onlyOpen").checked ? cases.filter((c) => !settled(c)) : [...cases];
  if (sort === "hot") rows.sort((a, b) => total(b) - total(a) || b.id - a.id);
  if (!rows.length && cases.length) {
    $("list").replaceChildren(el("li", "none", "미판결 사건이 없습니다. 모두 판결하셨습니다."));
    return;
  }
  $("list").replaceChildren(...rows.map((c) => {
    const row = el("button", "row");
    row.type = "button";
    if (c === current) row.setAttribute("aria-current", "true");
    const mine = votes[c.id];
    const state = el("span", `state ${mine || ""}`, mine ? LABEL[mine] : "");
    row.append(el("span", "no", caseNo(c)), el("span", "name", c.title), state, el("span", "n", `${total(c)}명`));
    row.addEventListener("click", () => {
      if (busy) return;
      showCase(c);
      scrollTo({ top: 0, behavior: calm.matches ? "auto" : "smooth" });
    });
    const item = el("li");
    item.append(row);
    return item;
  }));
}

/* 고소장 */

function openFile() {
  $("fileError").textContent = "";
  $("fileDialog").showModal();
}

async function submitFile(event) {
  event.preventDefault();
  const title = $("title").value.trim();
  const story = $("story").value.trim();
  if (title.length < 2) {
    $("fileError").textContent = "무슨 죄인지 두 글자 이상 적어 주세요.";
    $("title").focus();
    return;
  }
  $("fileSubmit").disabled = true;
  $("fileError").textContent = "";
  try {
    const { withdraw_key, ...filed } = await court.file(title, story);
    keys[filed.id] = withdraw_key;
    save("trial.keys", keys);
    cases.unshift(filed);
    $("fileForm").reset();
    countStory();
    $("fileDialog").close();
    showCase(filed);
    $("notice").textContent = `${caseNo(filed)} 사건으로 접수했습니다. 친구에게 보내 판결을 받아 보세요.`;
    scrollTo({ top: 0 });
  } catch (error) {
    $("fileError").textContent = error.limited
      ? "같은 와이파이나 통신망에서 하루에 접수할 수 있는 10건을 모두 썼습니다. 내일 다시 접수해 주세요."
      : "접수하지 못했습니다. 적은 내용은 그대로 있으니 잠시 뒤에 다시 눌러 주세요.";
  } finally {
    $("fileSubmit").disabled = false;
  }
}

function countStory() {
  $("storyCount").textContent = `${$("story").value.length}/300`;
}

/* 고소 취하 */

function openWithdraw() {
  if (busy) return;
  $("withdrawCase").textContent = `${caseNo(current)} ${current.title}`;
  $("withdrawError").textContent = "";
  $("withdrawDialog").showModal();
}

async function submitWithdraw(event) {
  event.preventDefault();
  const c = current;
  $("withdrawSubmit").disabled = true;
  $("withdrawError").textContent = "";
  try {
    if (!await court.withdraw(c.id, keys[c.id])) {
      $("withdrawError").textContent = "취하할 수 없습니다. 이미 내려갔거나 이 브라우저에서 올린 사건이 아닙니다.";
      return;
    }
    cases = cases.filter((other) => other !== c);
    $("withdrawDialog").close();
    showFirst();
    $("notice").textContent = `${caseNo(c)} 고소를 취하했습니다. 이제 사이트에 보이지 않습니다.`;
  } catch {
    $("withdrawError").textContent = "취하하지 못했습니다. 잠시 뒤에 다시 눌러 주세요.";
  } finally {
    $("withdrawSubmit").disabled = false;
  }
}

async function share() {
  const url = `${location.origin}${location.pathname}?case=${current.id}`;
  const touch = matchMedia("(pointer: coarse)").matches;
  try {
    if (touch && navigator.share) {
      await navigator.share({ title: "사소한 재판", text: `${current.title}, 유죄일까 무죄일까?`, url });
    } else {
      await navigator.clipboard.writeText(url);
      $("notice").textContent = "링크를 복사했습니다. 친구에게 붙여 넣어 보내세요.";
    }
  } catch (error) {
    if (error.name !== "AbortError") $("notice").textContent = "링크를 복사하지 못했습니다. 주소창의 주소를 복사해 주세요.";
  }
}

/* 시작 */

for (const button of document.querySelectorAll(".stamp")) button.addEventListener("click", () => vote(button));
for (const button of document.querySelectorAll("[data-sort]")) {
  button.addEventListener("click", () => {
    sort = button.dataset.sort;
    for (const other of document.querySelectorAll("[data-sort]")) other.setAttribute("aria-pressed", String(other === button));
    drawList();
  });
}
$("onlyOpen").addEventListener("change", drawList);
$("next").addEventListener("click", goNext);
$("share").addEventListener("click", share);
$("fileOpen").addEventListener("click", openFile);
$("fileClose").addEventListener("click", () => $("fileDialog").close());
$("fileForm").addEventListener("submit", submitFile);
$("story").addEventListener("input", countStory);
$("withdraw").addEventListener("click", openWithdraw);
$("withdrawClose").addEventListener("click", () => $("withdrawDialog").close());
$("withdrawForm").addEventListener("submit", submitWithdraw);

// 처음 들어왔을 때는 아직 안 찍은 사건 중 가장 최근 것부터 보여 준다.
function showFirst(c = cases.find((c) => !settled(c)) || cases[0]) {
  if (c) return showCase(c);
  history.replaceState(null, "", location.pathname);
  drawList();
  showBlank("접수된 사건이 없습니다. 첫 번째로 고소해 보세요.");
}

async function start() {
  try {
    cases = await court.recent();
    const wanted = Number(new URLSearchParams(location.search).get("case"));
    let linked = cases.find((c) => c.id === wanted);
    let gone = false;
    if (!linked && Number.isSafeInteger(wanted) && wanted > 0) {
      linked = await court.find(wanted);
      if (linked) cases.push(linked);
      else gone = true;
    }
    landed = gone; // 내려간 사건의 주소는 남겨 두지 않는다.
    showFirst(linked);
    if (gone) $("notice").textContent = "링크로 들어온 사건은 취하됐거나 내려갔습니다. 대신 다른 사건을 보여 드립니다.";
  } catch {
    showBlank("사건 기록을 가져오지 못했습니다. 잠시 뒤에 새로고침해 주세요.");
  }
}
start();
