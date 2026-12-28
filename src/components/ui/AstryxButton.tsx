import '@astryxdesign/core/astryx.css';
import { Button } from '@astryxdesign/core/Button';
import type { ButtonProps } from './Button.tsx';

const variants = { primary: 'primary', secondary: 'secondary', outline: 'secondary', ghost: 'ghost', danger: 'destructive' } as const;
const heights = { sm: 36, md: 40, lg: 46 };

export default function AstryxButton({ variant = 'primary', size = 'md', loading, icon, children, disabled, type = 'button', style, ...rest }: ButtonProps) {
  return (
    <Button
      {...(rest as object)}
      type={type}
      label={rest['aria-label'] ?? (typeof children === 'string' ? children : '')}
      variant={variants[variant]}
      size={size}
      icon={icon}
      isLoading={loading}
      isDisabled={disabled}
      style={{ minHeight: heights[size], ...style }}
    >
      {children}
    </Button>
  );
}
