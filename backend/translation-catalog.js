// Only accept non-empty, bounded strings for the exact known catalog keys.
export const validTranslation = value => typeof value === 'string' && value.trim().length > 0 && value.length < 2500;
export const pickTranslations = (strings, source) => Object.fromEntries(
  strings.filter(key => source && Object.hasOwn(source, key) && validTranslation(source[key]))
    .map(key => [key, source[key]])
);
export const catalogComplete = (strings, dict) => strings.every(
  key => dict && Object.hasOwn(dict, key) && validTranslation(dict[key])
);

// The model returns indexed values so ordering errors cannot shift the entire catalog.
// Accept the old array format only when its length exactly matches the requested batch.
export function decodeBatch(items, response) {
  const values = response?.translations;
  const out = {};
  if (Array.isArray(values) && values.length === items.length) {
    items.forEach((item, i) => { if (validTranslation(values[i])) out[item.id] = values[i]; });
  } else if (values && typeof values === 'object' && !Array.isArray(values)) {
    for (const item of items) {
      if (Object.hasOwn(values, item.id) && validTranslation(values[item.id])) out[item.id] = values[item.id];
    }
  }
  return out;
}

// Process small batches with bounded parallelism and retry only missing entries.
// The mutable draft is exposed to polling clients, but never saved as a complete cache.
export async function fillCatalog({strings, draft, translate, batchSize=24, concurrency=2, attempts=3}) {
  const missing = strings.filter(key => !Object.hasOwn(draft, key) || !validTranslation(draft[key]));
  const batches = [];
  for (let i=0; i<missing.length; i+=batchSize) batches.push(missing.slice(i, i+batchSize));
  let next=0;
  const failures=[];
  async function worker() {
    while (next < batches.length) {
      const batch=batches[next++].map((text,i)=>({id:'t'+i,text}));
      let pending=batch;
      let lastError;
      for (let attempt=0; attempt<attempts && pending.length; attempt++) {
        try {
          const decoded=decodeBatch(pending, await translate(pending));
          for (const item of pending) if (Object.hasOwn(decoded,item.id)) draft[item.text]=decoded[item.id];
          pending=pending.filter(item=>!Object.hasOwn(decoded,item.id));
          if (pending.length) lastError=new Error('Missing or invalid indexed translations');
        } catch (error) { lastError=error; }
      }
      if (pending.length) failures.push({count:pending.length,error:lastError?.message||'Invalid catalog response'});
    }
  }
  await Promise.all(Array.from({length:Math.min(concurrency,batches.length)},worker));
  if (failures.length || !catalogComplete(strings,draft)) {
    throw Error('UI catalog incomplete ('+strings.filter(key=>!Object.hasOwn(draft,key)||!validTranslation(draft[key])).length+' missing): '+(failures[0]?.error||'invalid response'));
  }
  return pickTranslations(strings,draft);
}
