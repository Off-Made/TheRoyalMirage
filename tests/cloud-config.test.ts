/**
 * Collegamento a Supabase: senza dati validi il sito resta in modalita' ospite.
 */
import { describe, expect, it } from 'vitest';
import { readCloudConfig } from '../src/cloud/supabase';

const URL_OK = 'https://abcdefgh.supabase.co';
const KEY_OK = 'sb_publishable_test';

describe('readCloudConfig', () => {
  it('senza variabili: modalita ospite', () => {
    expect(readCloudConfig({})).toBeNull();
  });

  it('con una sola variabile: modalita ospite', () => {
    expect(readCloudConfig({ VITE_SUPABASE_URL: URL_OK })).toBeNull();
    expect(readCloudConfig({ VITE_SUPABASE_ANON_KEY: KEY_OK })).toBeNull();
  });

  it('variabili vuote o solo spazi: modalita ospite', () => {
    expect(readCloudConfig({ VITE_SUPABASE_URL: '  ', VITE_SUPABASE_ANON_KEY: '' })).toBeNull();
  });

  it('URL non valido o non https: modalita ospite', () => {
    expect(readCloudConfig({ VITE_SUPABASE_URL: 'non-un-url', VITE_SUPABASE_ANON_KEY: KEY_OK })).toBeNull();
    expect(readCloudConfig({ VITE_SUPABASE_URL: 'http://abcdefgh.supabase.co', VITE_SUPABASE_ANON_KEY: KEY_OK })).toBeNull();
  });

  it('dati validi: collegamento attivo, spazi e barra finale tolti', () => {
    expect(readCloudConfig({ VITE_SUPABASE_URL: ` ${URL_OK}/ `, VITE_SUPABASE_ANON_KEY: ` ${KEY_OK} ` })).toEqual({
      url: URL_OK,
      key: KEY_OK,
    });
  });

  it('in locale accetta http://localhost', () => {
    expect(readCloudConfig({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_ANON_KEY: KEY_OK })).toEqual({
      url: 'http://localhost:54321',
      key: KEY_OK,
    });
  });
});
