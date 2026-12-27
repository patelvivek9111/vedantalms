import { useCallback, useEffect, useState } from 'react';
import api from '../../services/api';
import type { InAppPreferenceKey } from './notificationPreferenceConfig';

/** Loads the signed-in person's notification choices and saves each change straight away. */
export function useNotificationPreferences() {
  const [preferences, setPreferences] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const reload = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await api.get('/notifications/preferences');
      if (response.data.success) setPreferences(response.data.data);
    } catch {
      setError('Failed to load notification preferences');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(false), 3000);
    return () => window.clearTimeout(timer);
  }, [success]);

  const toggle = async (keys: InAppPreferenceKey[], enabled: boolean) => {
    if (!preferences) return;
    const previous = preferences;
    const updated = {
      ...preferences,
      inApp: { ...preferences.inApp, ...Object.fromEntries(keys.map((key) => [key, enabled])) },
    };
    setPreferences(updated);
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await api.put('/notifications/preferences', updated);
      setSuccess(true);
    } catch {
      setError('Failed to save preferences');
      setPreferences(previous);
    } finally {
      setSaving(false);
    }
  };

  return { preferences, loading, saving, error, success, reload, toggle };
}
