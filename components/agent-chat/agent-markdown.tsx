'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

type AgentMarkdownProps = {
  content: string;
};

// 일반 대화 답변 — 로컬 AI 가 쓴 마크다운(목록·강조·코드 블록·표)을 걷어 내지 않고 그대로 그린다.
// 줄바꿈 하나도 살리고(whitespace-pre-line), 답에 적힌 이미지 주소는 불러오지 않는다(대화가 기기 밖으로 요청을 내지 않게).
export function AgentMarkdown({ content }: Readonly<AgentMarkdownProps>) {
  return (
    <div className="space-y-2 [&_li>p]:my-0">
      <ReactMarkdown
        // 물결표 하나는 취소선으로 보지 않는다 — "10~20분, 3~4회"처럼 범위를 적은 글에 줄이 그어진다
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        disallowedElements={['img']}
        components={{
          h1: ({ children }) => <p className="text-base font-bold">{children}</p>,
          h2: ({ children }) => <p className="text-base font-bold">{children}</p>,
          h3: ({ children }) => <p className="font-bold">{children}</p>,
          h4: ({ children }) => <p className="font-semibold">{children}</p>,
          p: ({ children }) => <p className="whitespace-pre-line">{children}</p>,
          ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children, start }) => (
            <ol start={start} className="list-decimal space-y-1 pl-5">
              {children}
            </ol>
          ),
          a: ({ children, href }) => (
            <a className="text-blue-500 underline hover:text-blue-600" target="_blank" rel="noreferrer" href={href}>
              {children}
            </a>
          ),
          code: ({ children }) => (
            <code className="rounded bg-zinc-200 px-1 py-0.5 text-xs dark:bg-zinc-700">{children}</code>
          ),
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-lg bg-zinc-200 p-3 text-xs whitespace-pre dark:bg-zinc-900 [&_code]:bg-transparent [&_code]:p-0">
              {children}
            </pre>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-zinc-300 pl-3 dark:border-zinc-600">{children}</blockquote>
          ),
          // 칸이 많으면 말풍선을 넘지 않고 표 안에서 가로로 스크롤한다
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="border-collapse text-xs">{children}</table>
            </div>
          ),
          th: ({ children, style }) => (
            <th
              style={style}
              className="border border-zinc-300 bg-zinc-200 px-2 py-1 text-left font-semibold dark:border-zinc-600 dark:bg-zinc-700"
            >
              {children}
            </th>
          ),
          td: ({ children, style }) => (
            <td style={style} className="min-w-16 border border-zinc-300 px-2 py-1 align-top dark:border-zinc-600">
              {children}
            </td>
          ),
          hr: () => <hr className="border-zinc-300 dark:border-zinc-600" />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
