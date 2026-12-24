export function trend(statuses: string[]) {
  const history = statuses.slice(0, 10);
  const changes = history.slice(1).filter((v, i) => v !== history[i]).length;
  const attempts = history.filter((v) => v === "passed" || v === "failed");
  return {
    samples: history.length,
    passes: history.filter((v) => v === "passed").length,
    changes,
    label:
      history.length < 2
        ? "首次记录"
        : attempts.length !== history.length
          ? "含非业务结果"
          : changes
            ? "结果有变化"
            : history[0] === "passed"
              ? "连续通过"
              : "连续失败",
  };
}
