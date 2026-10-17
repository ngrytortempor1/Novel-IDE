import React, { useEffect, useState } from "react";
import { describeError } from "./errors";

export function CompactProgress(p: { projectId: string; open(): void }) {
  const [epoch, setEpoch] = useState(0);
  const [data, setData] = useState<{
    date: string;
    net: number;
    target: number;
    resolved: number;
    held: number;
    tasks: number;
    timezone: string;
  }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = window.novel.onEvent(({ event, data }) => {
      if (
        data.project_id === p.projectId &&
        [
          "document.saved",
          "project.changed",
          "dependencies.changed",
          "writing.progress.changed",
        ].includes(event)
      ) {
        clearTimeout(timer);
        timer = setTimeout(() => setEpoch((v) => v + 1), 800);
      }
    });
    const minute = setInterval(() => setEpoch((v) => v + 1), 60000);
    return () => {
      clearTimeout(timer);
      clearInterval(minute);
      unsubscribe();
    };
  }, [p.projectId]);
  useEffect(() => {
    let live = true;
    setData(undefined);
    setError("");
    void (async () => {
      const goals = (
        await window.novel.call("writing.goals.get", {
          project_id: p.projectId,
        })
      ).data;
      const parts = new Intl.DateTimeFormat("en", {
        timeZone: goals.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      const value = (type: string) =>
        parts.find((part) => part.type === type)!.value;
      const date = `${value("year")}-${value("month")}-${value("day")}`;
      const [progress, days] = await Promise.all([
        window.novel.call("writing.progress.query", {
          project_id: p.projectId,
        }),
        window.novel.call("revision.progress.days", {
          project_id: p.projectId,
          local_date: date,
        }),
      ]);
      if (!live) return;
      setData({
        date,
        timezone: goals.timezone,
        target: goals.daily_target,
        net:
          progress.days.find((day: any) => day.local_date === date)
            ?.net_delta || 0,
        resolved: days[0]?.resolved_count || 0,
        held: days[0]?.held_count || 0,
        tasks: days[0]?.task_count || 0,
      });
      setError("");
    })().catch((e) => {
      if (live) setError(describeError(e).message);
    });
    return () => {
      live = false;
    };
  }, [p.projectId, epoch]);
  return (
    <details className="compact-progress">
      <summary aria-label="今日の執筆と推敲の進捗">
        {error
          ? "進捗を再確認"
          : data
            ? `今日 ${data.net > 0 ? "+" : ""}${data.net.toLocaleString()} / ${data.target.toLocaleString()}字`
            : "進捗を確認中…"}
      </summary>
      <div className="progress-popover">
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          data && (
            <>
              <p>
                {data.date}（{data.timezone}）
              </p>
              <p>
                保存した本文の純増減 {data.net.toLocaleString()}字／目標{" "}
                {data.target.toLocaleString()}字
              </p>
              <p>
                推敲記録：確認した解決 {data.resolved}件・保留 {data.held}
                件・完了工程 {data.tasks}件
              </p>
              <small>
                空白とルビの読みを除く本文。総打鍵数ではありません。削った日も活動に含みます。
              </small>
            </>
          )
        )}
        <button onClick={p.open}>目標と推敲の進捗を開く</button>
        <button onClick={() => setEpoch((v) => v + 1)}>進捗を再確認</button>
      </div>
    </details>
  );
}
