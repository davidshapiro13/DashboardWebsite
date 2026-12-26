export const factGenres = ['Science & invention', 'Nature & animals', 'History & culture', 'Geography & places'] as const;
export const personGenres = ['Science & invention', 'Arts & entertainment', 'Writers & thinkers', 'Leaders & changemakers', 'Explorers & pioneers'] as const;
export type FactGenre = typeof factGenres[number];
export type PersonGenre = typeof personGenres[number];
export type LearningPreferences = {fact: FactGenre[]; person: PersonGenre[]};

// Step through the whole filtered collection, including collections of seven.
// The same local date and preference always produce the same selection.
export function dailyPick<T>(items:readonly T[], date:string):T {
 const day=Math.floor(Date.parse(date+'T00:00:00Z')/86400000);
 return items[((day+13)%items.length+items.length)%items.length];
}

// Preserve earlier single-topic preferences; an empty selection intentionally pauses a card.
export function normalizeLearning(value:unknown):LearningPreferences {
 const stored=(value&&typeof value==='object'?value:{}) as Record<string,unknown>;
 function topics<T extends string>(value:unknown,options:readonly T[]):T[]{
  if(Array.isArray(value))return options.filter(t=>value.includes(t));
  if(typeof value==='string'&&options.includes(value as T))return [value as T];
  return [...options];
 }
 return {fact:topics(stored.fact,factGenres),person:topics(stored.person,personGenres)};
}
