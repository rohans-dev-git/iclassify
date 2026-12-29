import type { IClassifyApi } from './types';

declare global {
  interface Window {
    iclassify: IClassifyApi;
  }
}

export {};
