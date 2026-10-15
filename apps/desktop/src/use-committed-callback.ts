import { useCallback, useLayoutEffect, useRef } from "react";

/** Stable event identity with the latest committed props, including feature policy. */
export function useCommittedCallback<T extends (...args: any[]) => any>(
  callback: T,
): T {
  const current = useRef(callback);
  useLayoutEffect(() => {
    current.current = callback;
  });
  return useCallback(
    ((...args: Parameters<T>) => current.current(...args)) as T,
    [],
  );
}
