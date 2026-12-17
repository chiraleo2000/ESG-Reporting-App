import React from 'react';

const MOTION_PROP_NAMES = [
  'initial',
  'animate',
  'exit',
  'variants',
  'transition',
  'whileHover',
  'whileTap',
  'whileInView',
  'whileFocus',
  'whileDrag',
  'layout',
  'layoutId',
  'custom',
  'drag',
  'dragConstraints',
  'onAnimationComplete',
  'viewport',
  'transformTemplate',
] as const;

const MOTION_PROPS = new Set<string>(MOTION_PROP_NAMES);

// Animation props are accepted for framer-motion API compatibility but are not forwarded to the DOM.
type MotionProps = React.AllHTMLAttributes<HTMLElement> & Partial<Record<(typeof MOTION_PROP_NAMES)[number], unknown>>;

const cache = new Map<string, React.ForwardRefExoticComponent<MotionProps & React.RefAttributes<HTMLElement>>>();

function createMotion(tag: string) {
  const Component = React.forwardRef<HTMLElement, MotionProps>((props, ref) => {
    const domProps: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
      if (!MOTION_PROPS.has(key)) domProps[key] = value;
    }
    const baseClassName = typeof domProps.className === 'string' ? domProps.className : '';
    const className = `${baseClassName} motion-fade`.trim();
    return React.createElement(tag, { ...domProps, className, ref });
  });
  Component.displayName = `motion.${tag}`;
  return Component;
}

export const motion = new Proxy({} as Record<string, React.ComponentType<MotionProps>>, {
  get(_target, prop: string | symbol) {
    if (typeof prop !== 'string') return undefined;
    if (!cache.has(prop)) cache.set(prop, createMotion(prop));
    return cache.get(prop);
  },
});

export const AnimatePresence: React.FC<{ children?: React.ReactNode } & Partial<Record<'mode' | 'initial', unknown>>> = ({ children }) => (
  <>{children}</>
);
