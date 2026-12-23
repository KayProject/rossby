// Shows one wording and gives a screen reader another, for text that only works by eye.
export function Spoken({ seen, heard }: { seen: string; heard: string }) {
  if (seen === heard) return <>{seen}</>
  return (
    <>
      <span aria-hidden="true">{seen}</span>
      <span className="visually-hidden">{heard}</span>
    </>
  )
}
