import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';

export function useBackend(name) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const newestRequest = useRef(0);
  const reload = useCallback(async (silent = false) => {
    // Polling and a user action may refresh the same panel together. Only the
    // newest fetch may replace the displayed state, so an older response
    // cannot put a just-confirmed request back into its previous status.
    const requestNumber = ++newestRequest.current;
    setState((current) => ({ ...current, loading: silent === true ? current.loading : true, error: null }));
    try {
      const data = await invoke(name);
      if (requestNumber === newestRequest.current) setState({ loading: false, data, error: null });
      return data;
    } catch (error) {
      if (requestNumber === newestRequest.current) setState((current) => ({
        loading: false, data: current.data, error: error.message || String(error),
      }));
      return null;
    }
  }, [name]);

  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
