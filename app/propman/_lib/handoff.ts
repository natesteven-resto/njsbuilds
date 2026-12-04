// Carries a dropped file from the Import page to the manager-report reader when it isn't a bank CSV.
let pending: File | null = null

export function handOff(file: File) { pending = file }
export function takeHandOff(): File | null { const f = pending; pending = null; return f }

/** A bank download is a CSV or text file; anything else (PDF, photo, Excel, Word, email) is a manager statement. */
export function isBankFile(file: File): boolean {
  return /\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv' || file.type === 'text/plain'
}
