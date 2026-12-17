import type { CommitImportMemory, CommitImportPlan, GithubCommit, Project, ReportHistoryItem } from '@/types';
import { classifyCommits } from '@/lib/commit-classifier/classify-commits';
import { textSimilarity } from '@/lib/commit-classifier/registered-tasks';

// GitHub 커밋 가져오기 백테스트 — 개발 모드에서 `await window.__commitEval({ fixture, runs })`.
// 날짜마다 그날 가져올 수 있었던 커밋·그 이전 기록·그 시점의 보정 메모리만 넘겨 분류하고, 사용자가 실제로 보고서에 저장한
// 작업(정답: 저장한 작업명·프로젝트·근거 커밋)과 견준다. 프롬프트·임계값·보정 규칙을 바꾸면 다시 돌려 숫자를 견준다.
// 메모리는 쓰지 않는다(memoryOverride) — 결과를 회원 메모리에 기억하지 않는다.

export type CommitEvalTruth = { final: string; suggested: string; project: string; shas: ReadonlyArray<string> };
export type CommitEvalDay = {
  date: string;
  commits: ReadonlyArray<GithubCommit>;
  history: ReadonlyArray<ReportHistoryItem>;
  // 가져오기 직전 폼(대개 비어 있다)과 오늘의 목표(직전 보고서의 익일 업무)
  today: ReadonlyArray<Project>;
  goals: ReadonlyArray<Project>;
  memory: CommitImportMemory;
  truth: ReadonlyArray<CommitEvalTruth>;
};

type TaskOutcome = {
  final: string;
  // 그 시점 프로덕션이 제안했던 이름(메모리 기록)
  before: string;
  // 이번 분류가 붙인 작업 이름(근거 커밋이 가장 많이 간 작업)
  now: string | null;
  simNow: number;
  simBefore: number;
  // 정답 작업의 커밋이 한 작업으로 모였는지
  together: boolean;
  projectOk: boolean;
  included: boolean;
};

export type CommitEvalResult = {
  date: string;
  run: number;
  ms: number;
  classifier: CommitImportPlan['classifier'];
  steps: number;
  commits: number;
  tasks: Array<TaskOutcome>;
  // 정답 작업과 관계없는 커밋으로만 만든 작업(가져오기 체크된 것) — 사용자가 넣지 않은 작업
  extraIncluded: Array<string>;
  // 서로 다른 정답 작업의 커밋을 하나로 섞은 작업
  mixed: Array<string>;
  plan: Array<{
    project: string;
    tasks: Array<{
      content: string;
      included: boolean;
      commits: number;
      details: Array<string>;
      progress: number;
      similarTo: string | null;
    }>;
  }>;
};

const mean = (xs: ReadonlyArray<number>) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export async function runCommitEval({
  fixture,
  runs = 1,
  only,
}: Readonly<{ fixture: ReadonlyArray<CommitEvalDay>; runs?: number; only?: ReadonlyArray<string> }>) {
  const results: Array<CommitEvalResult> = [];
  const days = fixture.filter((d) => !only || only.includes(d.date));
  for (const day of days) {
    for (let run = 1; run <= runs; run++) {
      const goalTaskIds = new Set(day.goals.flatMap((g) => g.tasks.map((t) => t.id)));
      const startedAt = performance.now();
      let steps = 0;
      const plan = await classifyCommits({
        userId: null,
        commits: day.commits,
        todayProjects: [...day.today, ...day.goals],
        goalTaskIds,
        reportDateKey: day.date,
        history: day.history,
        memoryOverride: day.memory,
        onProgress: () => {},
        onThinking: (thought) => {
          if (thought.conclusion !== null) steps++;
        },
      });
      const ms = Math.round(performance.now() - startedAt);

      const placed = plan.projects.flatMap((p) => p.tasks.map((t) => ({ project: p.name, task: t })));
      const truthOf = new Map(day.truth.flatMap((t, i) => t.shas.map((sha) => [sha, i] as const)));
      const tasks = day.truth.map((truth): TaskOutcome => {
        const holders = placed.filter(({ task }) => task.commits.some((c) => truth.shas.includes(c.sha)));
        const main = holders.sort(
          (a, b) =>
            b.task.commits.filter((c) => truth.shas.includes(c.sha)).length -
            a.task.commits.filter((c) => truth.shas.includes(c.sha)).length
        )[0];
        return {
          final: truth.final,
          before: truth.suggested,
          now: main?.task.content ?? null,
          simNow: main ? textSimilarity(main.task.content, truth.final) : 0,
          simBefore: textSimilarity(truth.suggested, truth.final),
          together: holders.length === 1,
          projectOk: main?.project.trim() === truth.project.trim(),
          included: main?.task.included ?? false,
        };
      });
      const extraIncluded = placed
        .filter(
          ({ task }) => task.included && task.commits.length > 0 && task.commits.every((c) => !truthOf.has(c.sha))
        )
        .map(({ project, task }) => `${project} · ${task.content}`);
      const mixed = placed
        .filter(
          ({ task }) => new Set(task.commits.flatMap((c) => (truthOf.has(c.sha) ? [truthOf.get(c.sha)] : []))).size > 1
        )
        .map(({ task }) => task.content);
      results.push({
        date: day.date,
        run,
        ms,
        classifier: plan.classifier,
        steps,
        commits: day.commits.length,
        tasks,
        extraIncluded,
        mixed,
        plan: plan.projects.map((p) => ({
          project: p.name,
          tasks: p.tasks.map((t) => ({
            content: t.content,
            included: t.included,
            commits: t.commits.length,
            details: t.details.map((d) => d.content),
            progress: t.progress,
            similarTo: t.similarTo,
          })),
        })),
      });
      const last = results.at(-1)!;
      console.info(
        `[commit-eval] ${day.date} #${run}: ${ms}ms, 이름 유사도 ${mean(last.tasks.map((t) => t.simNow)).toFixed(2)} (당시 ${mean(last.tasks.map((t) => t.simBefore)).toFixed(2)})`
      );
    }
  }
  const all = results.flatMap((r) => r.tasks);
  const summary = {
    days: days.length,
    runs,
    truthTasks: all.length,
    nameSimNow: Number(mean(all.map((t) => t.simNow)).toFixed(3)),
    nameSimBefore: Number(mean(all.map((t) => t.simBefore)).toFixed(3)),
    exactNow: all.filter((t) => t.simNow === 1).length,
    exactBefore: all.filter((t) => t.simBefore === 1).length,
    together: all.filter((t) => t.together).length,
    projectOk: all.filter((t) => t.projectOk).length,
    included: all.filter((t) => t.included).length,
    extraIncluded: results.reduce((n, r) => n + r.extraIncluded.length, 0),
    mixed: results.reduce((n, r) => n + r.mixed.length, 0),
    avgMs: Math.round(mean(results.map((r) => r.ms))),
    maxMs: Math.max(...results.map((r) => r.ms)),
  };
  console.table(summary);
  return { summary, results };
}

// 오늘의 목표 연결 PoC — 기존 작업 채점(taskScorePrompt)이 목표 작업에 주는 점수를 본다.
// 음성: 실제 목표(직전 보고서 익일 업무) × 그날 커밋 묶음 — 정답에서 목표로 간 커밋은 없었다.
// 양성: 정답 작업명 자체를 후보(그날 다른 정답 작업명·모니터링과 함께)로 두고 그 작업의 커밋을 채점한다(같은 작업을 사용자 표현으로 적은 경우).
export async function runGoalScorePoc({
  fixture,
  runs = 2,
}: Readonly<{ fixture: ReadonlyArray<CommitEvalDay>; runs?: number }>) {
  const { openPromptSession } = await import('@/lib/prompt-api');
  const { taskScorePrompt } = await import('@/lib/commit-classifier/prompts');
  const session = await openPromptSession({ timeoutMs: 30_000 });
  const rows: Array<{
    kind: 'pos' | 'neg';
    date: string;
    task: string;
    commits: Array<string>;
    scores: Array<number>;
  }> = [];
  const score = async (tasks: ReadonlyArray<string>, target: number, messages: ReadonlyArray<string>) => {
    const project: Project = {
      id: 'p',
      name: '',
      tasks: tasks.map((content, i) => ({ id: `t${i}`, content, progress: 100, details: [] })),
    };
    const { prompt, schema } = taskScorePrompt(project, messages);
    const out: Array<number> = [];
    for (let i = 0; i < runs; i++) {
      const result = await session
        .ask<{ scores: Array<{ taskId: string; score: number }> }>(prompt, schema)
        .catch(() => null);
      out.push(result?.scores.find((s) => s.taskId === `t${target}`)?.score ?? -1);
    }
    return out;
  };
  try {
    for (const day of fixture) {
      const goals = day.goals.flatMap((g) => g.tasks.map((t) => t.content));
      const truthBy = (sha: string) => day.truth.find((t) => t.shas.includes(sha));
      for (const truth of day.truth) {
        const messages = day.commits.filter((c) => truthBy(c.sha) === truth).map((c) => c.message);
        if (!messages.length) continue;
        for (let g = 0; g < goals.length; g++) {
          if (/모니터링/.test(goals[g])) continue;
          rows.push({
            kind: 'neg',
            date: day.date,
            task: goals[g],
            commits: messages,
            scores: await score(goals, g, messages),
          });
        }
        const candidates = [
          goals.find((g) => /모니터링/.test(g)) ?? '서비스 모니터링',
          ...day.truth.map((t) => t.final),
        ];
        rows.push({
          kind: 'pos',
          date: day.date,
          task: truth.final,
          commits: messages,
          scores: await score(candidates, candidates.indexOf(truth.final), messages),
        });
      }
      console.info(`[goal-poc] ${day.date} ${rows.length}`);
    }
  } finally {
    session.close();
  }
  const count = (kind: 'pos' | 'neg', min: number) =>
    rows.filter((r) => r.kind === kind && r.scores.every((s) => s >= min)).length;
  const summary = {
    pos: rows.filter((r) => r.kind === 'pos').length,
    neg: rows.filter((r) => r.kind === 'neg').length,
    posAll7: count('pos', 7),
    posAll8: count('pos', 8),
    negAll7: count('neg', 7),
    negAll8: count('neg', 8),
  };
  console.table(summary);
  return { summary, rows };
}
