import { useEffect, useState } from 'react';
import { call } from './storage';

// With keep, the previous argument's value stays visible (stale: true) until the new one arrives.
export function useRead(method, arg, revision = 0, { keep = false } = {}) {
  const [result, setResult] = useState({ value: undefined, error: '' });
  useEffect(() => {
    let current = true;
    call(method, ...(arg === undefined ? [] : [arg])).then(
      (value) => { if (current) setResult({ arg, value, error: '' }); },
      (failure) => { if (current) setResult({ arg, value: null, error: failure.message }); },
    );
    return () => { current = false; };
  }, [method, arg, revision]);
  if (result.arg === arg) return result;
  return keep && result.value ? { value: result.value, error: '', stale: true } : {};
}
