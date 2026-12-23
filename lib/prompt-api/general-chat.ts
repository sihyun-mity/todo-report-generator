import type { AgentChatTurn } from '@/types';
import { AGENT_CHAT_APP_SCORE, AGENT_CHAT_PROMPT_TIMEOUT_MS, AGENT_GENERAL_HISTORY_MAX_CHARS } from '@/constants';
import { hasRequestExpression, PROMPT_API_OPTIONS, readPromptStream, RETRYABLE_ERRORS, withModelLock } from '.';

// 서비스와 관계없는 대화("안녕", "파이썬이 뭐야?")는 앱 도구·지금 상황·의도 분류를 거치지 않고 로컬 AI 에 그대로 묻는다.
// 모든 말을 앱 요청으로 풀던 때는 "안녕"에 작성 중인 보고서를 읊거나 화면을 옮겼다.
//
// ① 서비스에서 쓰는 말이 하나도 없으면 모델에 묻지 않고 일반 대화로 본다.
// ② 서비스에만 쓰는 말 + 부탁·질문이면 묻지 않고 앱 요청으로 본다.
// ③ 그 사이(일상에서도 쓰는 "오늘·추가·보여줘", 앱 요청 바로 뒤의 말)는 모델이 점수로 가른다 — 애매하면 앱 요청이다(기능 요청을 놓치지 않게).

// 이 서비스에서만 쓰는 말
const APP_WORDS =
  /보고서|(업무|일일)\s*보고|금일|익일|진행률|(세부|하위)\s*항목|오늘의?\s*목표|새\s*소식|커밋|(다크|라이트)\s*모드|미완료|초기화|되돌|내보내|텍스트로\s*복원|패스키|나노|nano|새\s*대화/i;

// 서비스 기능을 부탁할 때도, 일상 대화에서도 쓰는 말 — 하나라도 있으면 묻지 않고 일반 대화로 정하지 않는다.
// agent-chat.ts 의 *_REQUEST 와 도구의 requires·preferredWhen 이 알아듣는 말은 여기에도 있어야 한다. "비워"가 빠져 있던 때
// "작성 중인 거 전부 비워줘"가 일반 대화로 가서 지우지 않고 "삭제하겠습니다"라고 답했다
const HINT_WORDS =
  /비워|비우|리셋|처음부터|넘겨|넘기|버려|버리|없애|제거|날려|치워|적어|채워|더해|등록|남겨|남은|올려|내려|보내|교체|덮어|대신|백업|다운|합쳐|중복|순서|맨\s*(위|앞|아래|뒤)|번째|날짜|목록|붙여|복원|반영|적용|똑같|그대로|맞춰|작성|폼|기기|패널|채팅|대화\s*창|숨겨|접어|꺼\s*줘|켜\s*줘|들어가|재시도|뒤로|로긴|제목|줄여|몇\s*(개|번|가지|건)|reset|clear|목표|기록|오늘|내일|어제|이번\s*(주|달)|지난\s*(주|달)|할\s*일|한\s*일|했어|했지|저장|복사|추가|삭제|지워|지우|빼|넣|옮|이동|바꿔|바꾸|고쳐|고치|변경|정리|요약|불러|가져|열어|열기|띄워|닫아|보여|어둡|어두|밝|눈부|모드|테마|화면|페이지|홈|설정|알림|공지|소식|로그인|로그아웃|회원|게스트|계정|비밀번호|탈퇴|깃허브|깃헙|가\s*줘|돌아가|취소|원래대로|다시|그거|그것|그걸|이거|이것|이걸|방금|아까|초안|사용법|기능|할\s*수\s*있|누구|github|commit|report|task|undo|save|dark|light|theme|login|news/i;

// 한 일·할 일을 적은 글에 나오는 말 — 업무 메모인지 가늠할 때도 쓴다(looksLikeWorkNotes)
const WORK_WORDS =
  /업무|작업|프로젝트|개발|배포|출시|테스트|오류|에러|버그|이슈|장애|회의|미팅|리뷰|리팩|검증|구현|수정|개선|적용|연동|설계|기획|디자인|문서|모니터링|점검|대응|처리|분석|조사|고쳤|끝냈|마쳤|만들었|완료|예정|진행|절반|퍼센트|%|\bQA\b|\bAPI\b|\bUI\b|\bPR\b/i;
export const hasWorkWords = (text: string) => WORK_WORDS.test(text);

// 인사·감사뿐인 말 — 앱이 방금 되물었어도 그 답이 아니다
const SOCIAL_ONLY =
  /^(안녕(하세요|하십니까)?|하이|헬로|hi|hello|hey|ㅎㅇ|반가워요?|고마워요?|감사(합니다|해요)|땡큐|thanks?|thank\s*you|잘\s*자요?|수고(했어|해|하셨어)요?|[ㅋㅎㅠㅜ]+)[\s.,!?~^ㅋㅎ]*$/i;

// Nano 가 누구인지·무엇을 할 수 있는지 묻는 말 — 앱 안내로 답한다(그대로 물으면 이메일 작성 같은 일반 AI 의 일을 늘어놓았다)
const ABOUT_NANO =
  /(뭐|뭘|무엇을?|무슨\s*(일|기능)을?|어떤\s*(걸|일을?|기능))\s*(까지\s*)?(할|해\s*줄|도와\s*줄)\s*수\s*있|(너|넌|니|네|당신)(는|가|의)?\s*(누구|정체|이름)|^자기\s*소개|사용법/;
export const asksAboutNano = (text: string) => ABOUT_NANO.test(text);
// 내가 한 일을 묻는 말 — 저장된 기록으로 답한다("어제 뭐 했지?")
const MY_RECORD =
  /(어제|그제|오늘|지난\s*(주|달)|이번\s*(주|달)|월요일|화요일|수요일|목요일|금요일)[^.?!\n]{0,8}(뭐|무엇|무슨\s*일|몇)[^.?!\n]{0,8}(했|썼)/;

// 보고서가 아닌 글을 써 달라는 말 — 앱에 없는 일이라 모델에 묻지 않고 일반 대화로 본다.
// 점수로만 가르던 때 휴가 신청 이메일 요청이 앱 요청으로 새어 "직접 써 드릴 수 없어요"라고 답했다(실제 Nano 3회 중 3회)
const OTHER_WRITING =
  /(메일|편지|문자|카톡|메시지|자기\s*소개|자소서|이력서|에세이|독후감|소설|동화|코드|함수|정규식|쿼리)[^.?!\n]{0,20}(써|작성해|만들어|짜|고쳐|다듬어|번역해)\s*(줘|주세요|줄래|주라)|번역해?\s*(줘|주세요|줄래)/;
const REPORT_ITEM = /작업|업무|프로젝트|항목/;

// 이보다 길면 붙여 넣은 글일 수 있다 — 글 속 낱말("진행·보고서")에 걸리지 않게 규칙으로 앱 요청이라고 정하지 않고 모델에 묻는다
const LONG_TEXT_CHARS = 80;
// 가르는 데는 앞뒤만 넘긴다(부탁은 대개 글의 처음이나 끝에 있다)
const excerpt = (text: string) => (text.length <= 900 ? text : `${text.slice(0, 600)}\n…\n${text.slice(-300)}`);

// 부탁 표현이 없어도 이 길이를 넘으면 한 일을 적은 글일 수 있어 모델에 묻는다
const LONG_STATEMENT_CHARS = 25;

const wordsOf = (text: string) => text.split(/[^0-9A-Za-z가-힣]+/).filter((w) => w.length >= 2);

type RouteOptions = {
  history: ReadonlyArray<AgentChatTurn>;
  // 요청이 어떤 도구를 분명히 가리킨다(preferredWhen)
  pointsAtTool: boolean;
  // 작성 중인 보고서에 있는 프로젝트·작업·세부 항목 이름
  names: ReadonlyArray<string>;
  signal: AbortSignal;
};

export const isGeneralChat = async ({ history, pointsAtTool, names, signal }: Readonly<RouteOptions>) => {
  const last = history.at(-1);
  if (last?.role !== 'user') return false;
  const text = last.text.trim();
  if (SOCIAL_ONLY.test(text)) return true;
  const isLong = text.length > LONG_TEXT_CHARS;
  if (!isLong && (pointsAtTool || ABOUT_NANO.test(text) || MY_RECORD.test(text) || names.some((n) => text.includes(n))))
    return false;

  const before = history.slice(0, -1);
  const previous = before.at(-1);
  const afterApp = !!previous && !(previous.role === 'assistant' && previous.general);
  // 앱이 방금 되물었으면 그 답이다 — "QA"처럼 서비스에서 쓰는 말이 없어도 원래 요청으로 이어 간다
  if (afterApp && previous.role === 'assistant' && /[?？]\s*$/.test(previous.text)) return false;
  if (OTHER_WRITING.test(text) && !APP_WORDS.test(text) && !REPORT_ITEM.test(text)) return true;
  if (!isLong && APP_WORDS.test(text) && (hasRequestExpression(text) || HINT_WORDS.test(text))) return false;

  const textWords = wordsOf(text);
  const related = names.filter((name) => wordsOf(name).some((w) => textWords.some((t) => t.startsWith(w))));
  const mayBeNotes = text.length >= LONG_STATEMENT_CHARS && !hasRequestExpression(text);
  if (
    !afterApp &&
    !mayBeNotes &&
    related.length === 0 &&
    !APP_WORDS.test(text) &&
    !HINT_WORDS.test(text) &&
    !hasWorkWords(text)
  )
    return true;

  const lastUser = before.findLast((t) => t.role === 'user');
  const exchange = [
    ...(lastUser ? [`User: ${lastUser.text.slice(0, 200)}`] : []),
    ...(previous?.role === 'assistant' ? [`Assistant: ${previous.text.slice(0, 300)}`] : []),
    ...(previous?.role === 'tool' ? [`(the app ran "${previous.name}")`] : []),
  ].join('\n');
  const prompt = `A chat box sits inside a Korean work-report app. People use it to operate the app, but they also just chat with it like any general AI.
The app can: write and edit the work report being written (add, delete, move, rename tasks and projects, progress %), turn notes about work the user did or plans to do into a report, look up, count or summarize saved reports, save/copy/export, undo a change, show service news, move between screens (home, settings, news, login), switch dark/light mode, import GitHub commits, and explain how to use the app or what it can do.
${exchange ? `\n## Previous exchange\n${exchange}\n` : ''}${related.length > 0 ? `\n## Items in the report being written\n${related.slice(0, 10).join('\n')}\n` : ''}
## Message
${excerpt(text)}

## Task
Score 0-10 how likely the message is meant for the app.
- 8-10: it asks for one of the app functions above, asks about the user's own reports, account or this app, describes work the user did or will do (even as a long note), pastes a work report to fill the form, or follows up on an app action in the previous exchange (e.g. "내일 걸로 옮겨줘", "어제 뭐 했지?", "QA 끝냈어", "왜 안 됐어?").
- 4-7: unclear.
- 0-3: greeting, small talk, feelings, daily life, general knowledge, advice, translation, coding or writing help that needs nothing from the app, or a pasted article, essay or story to translate, summarize, fix or discuss (e.g. "오늘 저녁 뭐 먹지?", "파이썬 리스트에 값 추가하는 법 알려줘", "요즘 일이 너무 힘들어", "농담 하나 해줘").
Judge what the user wants, not single words: work words inside a pasted text or a general question do not make it an app request. Writing or editing anything other than the work report itself (an email, a message, an essay, code, a plan for a trip) is 0-3, even when it is about work. A bare command or app feature name (e.g. "저장", "다크모드", "되돌려줘") is for the app.
"topic" is a few English words on what the message is about.`;
  try {
    const raw = await promptOnce([], prompt, signal, {
      type: 'object',
      properties: {
        topic: { type: 'string', maxLength: 60 },
        score: { type: 'integer', minimum: 0, maximum: 10 },
      },
      required: ['topic', 'score'],
      additionalProperties: false,
    });
    const { score } = JSON.parse(raw) as { score?: number };
    return typeof score === 'number' && score < AGENT_CHAT_APP_SCORE;
  } catch (error) {
    // 가르지 못하면 앱 요청으로 본다 — 의도 분류가 대화도 처리한다
    if (signal.aborted) throw error;
    return false;
  }
};

const promptOnce = (
  initialPrompts: Array<LanguageModelMessage>,
  prompt: string,
  signal: AbortSignal,
  schema: object | null,
  onText?: (text: string) => void
) =>
  withModelLock(async () => {
    signal.throwIfAborted();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const session = await LanguageModel.create({
      ...PROMPT_API_OPTIONS,
      ...(initialPrompts.length > 0
        ? { initialPrompts: initialPrompts as LanguageModelCreateOptions['initialPrompts'] }
        : {}),
      signal,
    });
    try {
      // 시간 제한은 전체가 아니라 "글이 멈춘 시간"으로 센다 — 긴 답이 쓰는 도중에 끊기지 않게. 글자 수도 제한하지 않는다
      const stalled = new AbortController();
      const restart = () => {
        clearTimeout(timer);
        timer = setTimeout(
          () => stalled.abort(new DOMException('AI response stalled', 'TimeoutError')),
          AGENT_CHAT_PROMPT_TIMEOUT_MS
        );
      };
      restart();
      const options = {
        ...(schema ? { responseConstraint: schema } : {}),
        signal: AbortSignal.any([stalled.signal, signal]),
      };
      if (!onText) return await session.prompt(prompt, options);
      return await readPromptStream(session.promptStreaming(prompt, options), (text) => {
        restart();
        onText(text);
      });
    } finally {
      clearTimeout(timer);
      session.destroy();
    }
  }, 'chat');

// 앞의 일반 대화만 이어 넘긴다 — 앱 요청의 답(보고서 내용)이 섞이면 "안녕"에도 보고서 이야기를 했다
const generalHistory = (before: ReadonlyArray<AgentChatTurn>) => {
  const picked: Array<LanguageModelMessage> = [];
  let chars = 0;
  for (let i = before.length - 1; i > 0; i--) {
    const answer = before[i];
    const question = before[i - 1];
    if (answer.role !== 'assistant' || !answer.general || question.role !== 'user') continue;
    // 바로 앞 대화는 길어도 끝부분을 남긴다 — "계속 써줘"가 이어지게
    const room = AGENT_GENERAL_HISTORY_MAX_CHARS - chars;
    chars += answer.text.length + question.text.length;
    if (chars > AGENT_GENERAL_HISTORY_MAX_CHARS && picked.length > 0) break;
    picked.unshift(
      { role: 'user', content: question.text.slice(0, room / 4) },
      { role: 'assistant', content: answer.text.slice(-(room * 3) / 4) }
    );
  }
  return picked;
};

const ASKS_TIME = /몇\s*시|며칠|몇\s*(월|일)|날짜|요일|시간|오늘|내일|어제/;

// 사용자의 말을 그대로 넘긴다 — 덧붙이는 지시는 한국어로 답하라는 것뿐이다(날짜·시각을 말하면 지금 시각만 함께 준다)
export const answerGeneralChat = async (
  history: ReadonlyArray<AgentChatTurn>,
  signal: AbortSignal,
  onAnswer: (text: string) => void
): Promise<AgentChatTurn> => {
  const last = history.at(-1);
  const said = last?.role === 'user' ? last.text : '';
  const now = ASKS_TIME.test(said)
    ? ` Now: ${new Date().toLocaleString('ko-KR', { dateStyle: 'full', timeStyle: 'short' })}.`
    : '';
  const initial: Array<LanguageModelMessage> = [
    {
      role: 'system',
      content: `Always reply in natural Korean only. Do not add an English translation of your reply.${now}`,
    },
    ...generalHistory(history.slice(0, -1)),
  ];
  const run = () => promptOnce(initial, said, signal, null, onAnswer);
  let raw: string;
  try {
    raw = await run();
  } catch (error) {
    if (signal.aborted || !(error instanceof DOMException && RETRYABLE_ERRORS.has(error.name))) throw error;
    raw = await run();
  }
  const text = raw.trim();
  onAnswer(text);
  return { role: 'assistant', text, general: true };
};
