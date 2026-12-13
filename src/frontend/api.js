import { useCallback, useEffect, useRef, useState } from 'react';
import { events, invoke } from '@forge/bridge';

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

export function useRequestDetail(id) {
  const [state, setState] = useState({ loading: false, data: null, error: null });
  const newestRequest = useRef(0);
  const reload = useCallback(async (known = null) => {
    if (!id && !known) return null;
    const requestNumber = ++newestRequest.current;
    if (known?.id === id) {
      setState({ loading: false, data: known, error: null });
      return known;
    }
    setState((current) => ({ ...current, loading: !current.data, error: null }));
    try {
      const data = await invoke('collaborationRead', { id });
      if (requestNumber === newestRequest.current) setState({ loading: false, data, error: null });
      return data;
    } catch (error) {
      if (requestNumber === newestRequest.current) setState({ loading: false, data: null,
        error: error.message || String(error) });
      return null;
    }
  }, [id]);
  useEffect(() => { if (id) reload(); else setState({ loading: false, data: null, error: null }); }, [id, reload]);
  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    let subscription;
    events.on('private-match-request-changed', (payload) => {
      if (active && payload?.id === id) reload();
    }).then((value) => { if (active) subscription = value; else value.unsubscribe(); }).catch(() => {});
    return () => { active = false; subscription?.unsubscribe(); };
  }, [id, reload]);
  return { ...state, reload };
}

export function useRefreshOnFocus(reload, enabled = true) {
  useEffect(() => {
    if (!enabled) return undefined;
    const onFocus = () => { if (document.visibilityState === 'visible') reload(true); };
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('focus', onFocus);
    return () => { document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('focus', onFocus); };
  }, [enabled, reload]);
}

export function useRefreshOnAppEvent(eventName, reload) {
  useEffect(() => {
    let active = true;
    let subscription;
    events.on(eventName, () => { if (active) reload(true); }).then((value) => {
      if (active) subscription = value;
      else value.unsubscribe();
    }).catch(() => {});
    return () => { active = false; subscription?.unsubscribe(); };
  }, [eventName, reload]);
}

export function useVisiblePolling(reload, enabled, delay = 60000) {
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') reload(true);
    }, delay);
    return () => clearInterval(timer);
  }, [reload, enabled, delay]);
}
