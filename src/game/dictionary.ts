/** Fetch the bundled word list (public/words.txt, one uppercase word per line). */
export async function loadWordList(): Promise<string[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}words.txt`);
  if (!res.ok) throw new Error(`Could not load dictionary (${res.status})`);
  return (await res.text()).split('\n').filter(Boolean);
}

let dictionaryPromise: Promise<Set<string>> | null = null;

export function loadDictionary(): Promise<Set<string>> {
  dictionaryPromise ??= loadWordList().then((words) => new Set(words));
  return dictionaryPromise;
}
