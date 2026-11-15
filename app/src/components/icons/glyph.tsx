import type { ReactElement, ReactNode, SVGProps } from "react";

// How every icon in ./glyphs is drawn. The drawings themselves are generated
// (scripts/gen-icons.mjs); this file is written by hand.

export type IconProps = SVGProps<SVGSVGElement> & {
  /** Width and height. Most screens size icons with a class (size-4) instead. */
  size?: number | string;
  /** 2.5 or more picks the thick cut, where an icon has one (ticks, plus, minus). */
  strokeWidth?: number | string;
};
export type IconType = (props: IconProps) => ReactElement;

const SOLID = /(^|\s)fill-current(\s|$)/;

/**
 * One icon. `base` is its usual soft cut; `bold` is for tiny sizes and
 * `fill` is the solid shape (asked for with the class "fill-current").
 */
export function glyph(base: ReactNode, bold?: ReactNode, fill?: ReactNode): IconType {
  return function Icon({ size = 24, strokeWidth, className, ...rest }: IconProps) {
    const body =
      fill && typeof className === "string" && SOLID.test(className)
        ? fill
        : bold && strokeWidth != null && Number(strokeWidth) >= 2.5
          ? bold
          : base;
    return (
      <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 256 256" fill="currentColor" className={className} {...rest}>
        {body}
      </svg>
    );
  };
}
