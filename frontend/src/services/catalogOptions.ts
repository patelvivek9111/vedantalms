import api from './api';
import type { InstitutionMode } from './academicApi';

export type CatalogJoining = 'direct' | 'approval' | 'office';

/** The institution's catalog rules, with its subject list and the classes or levels a course can be for. */
export interface CatalogOptions {
  mode: InstitutionMode;
  joining: CatalogJoining;
  ownClassOnly: boolean;
  subjects: string[];
  levels: string[];
}

export async function fetchCatalogOptions(): Promise<CatalogOptions> {
  const { data } = await api.get('/catalog/options');
  return data.data;
}
