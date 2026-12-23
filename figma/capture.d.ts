import type {RenderInput} from "@gp/core";

export interface Layer {
  name: string;
  section: string;
  opacity: number;
  transform: number[];
  color?: string;
  blend?: string;
  width: number;
  height: number;
  bytes?: HTMLCanvasElement;
  mask?: HTMLCanvasElement;
  svg?: string;
  text?: string;
  size: number;
  family: string;
  weight: number;
  spacing: number;
}
export function capture(input: RenderInput, sources: Map<unknown, {name:string}>,
  createCanvas:(width:number,height:number)=>HTMLCanvasElement,
  snapshot:(canvas:HTMLCanvasElement)=>HTMLCanvasElement, reference:false
): {layers:Layer[];width:number;height:number};
