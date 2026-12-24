export function waitingSceneState({
  allSet,
  waiting,
  askedFrom,
  answer,
  revealed,
}: {
  allSet: boolean;
  waiting: boolean;
  askedFrom: number | null;
  answer: number | undefined;
  revealed: number;
}) {
  const ready = !allSet && askedFrom !== null && answer !== undefined && answer > askedFrom && revealed <= askedFrom;
  return { visible: !allSet && (waiting || ready), ready };
}
