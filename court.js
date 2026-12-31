// 수파베이스와 주고받는 일만 맡는다. 키는 브라우저에 공개해도 되는 publishable 키이고,
// 방문자가 할 수 있는 일은 폴더의 supabase*.sql이 정한다.
const COURT_URL = "https://rydgvhzirnvjlhxqmdqp.supabase.co/rest/v1";
const COURT_KEY = "sb_publishable_9peVXC-RRELhzd9huWv-FA_2e9kgQhb";
const COURT_FIELDS = "id,title,story,guilty,innocent,created_at";

async function courtRequest(path, options = {}) {
  const response = await fetch(COURT_URL + path, {
    ...options,
    headers: { apikey: COURT_KEY, "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) {
    const error = new Error(`수파베이스 응답 ${response.status}`);
    error.limited = response.status === 429; // 같은 IP에서 한도를 다 쓴 경우
    throw error;
  }
  return response.json();
}

const court = {
  recent: () => courtRequest(`/trial_cases?select=${COURT_FIELDS}&order=id.desc&limit=200`),

  // 없는 사건이면 undefined
  find: async (id) => (await courtRequest(`/trial_cases?select=${COURT_FIELDS}&id=eq.${id}`))[0],

  // 접수한 사건에 취하 열쇠(withdraw_key)가 함께 온다. 열쇠는 이때 한 번만 받을 수 있다.
  file: (title, story) => courtRequest("/rpc/trial_file", {
    method: "POST",
    body: JSON.stringify({ title, story }),
  }),

  // 열쇠가 맞아서 사이트에서 내렸으면 true
  withdraw: (id, key) => courtRequest("/rpc/trial_withdraw", {
    method: "POST",
    body: JSON.stringify({ case_id: id, withdraw_key: key }),
  }),

  // 새 표 수 { guilty, innocent }. 내려간 사건이면 undefined
  vote: async (id, verdict) => (await courtRequest("/rpc/trial_vote", {
    method: "POST",
    body: JSON.stringify({ case_id: id, verdict }),
  }))[0],
};
