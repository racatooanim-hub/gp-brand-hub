import { useEffect, useRef } from "react";
import type { Issue } from "@gp/core";
import { drawPost, type DrawArgs } from "./browser";

interface Props {
  args: Omit<DrawArgs, "scale"> & { scale: number };
  ready: boolean;
  onIssues?: (issues: Issue[]) => void;
  className?: string;
  label?: string;
}

/** Холст с постом. Рисует через общий движок @gp/core, тот же, что используется при экспорте. */
export function PostCanvas({ args, ready, onIssues, className, label }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cb = useRef(onIssues);
  cb.current = onIssues;
  const { brand, template, format, lang, data, images, logos, assets, scale, placeholders } = args;

  useEffect(() => {
    if (!ready || !ref.current) return;
    const id = requestAnimationFrame(() => {
      if (!ref.current) return;
      const res = drawPost(ref.current, { brand, template, format, lang, data, images, logos, assets, scale, placeholders });
      cb.current?.(res.issues);
    });
    return () => cancelAnimationFrame(id);
  }, [ready, brand, template, format, lang, data, images, logos, assets, scale, placeholders]);

  return <canvas ref={ref} className={className} role="img" aria-label={label} />;
}
