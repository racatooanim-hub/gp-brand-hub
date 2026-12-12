/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" в веб-версии без сервера (vite --mode static) */
  readonly VITE_STATIC?: string;
}
