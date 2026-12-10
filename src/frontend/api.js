import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';

export function useBackend(name) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(async (silent = false) => {
    setState((current) => ({ ...current, loading: silent === true ? current.loading : true, error: null }));
    try {
      const data = await invoke(name);
      setState({ loading: false, data, error: null });
    } catch (error) {
      setState({ loading: false, data: null, error: error.message || String(error) });
    }
  }, [name]);

  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
