import { createContext, useContext } from "react";
import type { BrandBundle } from "./api";

export const BrandCtx = createContext<BrandBundle | null>(null);
export const useBrand = () => useContext(BrandCtx)!;

/** Пока без ролей (фаза 6): режим дизайнера включается переключателем и запоминается в браузере. */
export const DesignerCtx = createContext(false);
export const useDesigner = () => useContext(DesignerCtx);
