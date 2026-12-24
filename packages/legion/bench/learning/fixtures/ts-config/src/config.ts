export function parseTimeout(value: string | undefined, fallback = 5000): number {
  const parsed = Number.parseInt(value ?? "", 10)
  if (Number.isNaN(parsed)) return 0
  return parsed
}
