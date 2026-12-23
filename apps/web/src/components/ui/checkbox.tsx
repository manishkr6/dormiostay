import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

type Props = Omit<ComponentPropsWithRef<'input'>, 'type'> & { label: ReactNode };
export function Checkbox({ label, id, className, ...props }: Props) {
  const generatedId = useId();
  return (
    <label className={cn('choice', className)} htmlFor={id ?? generatedId}>
      <input {...props} id={id ?? generatedId} type="checkbox" />
      {/* One flex item, so a label with a link inside still reads as a sentence. */}
      {typeof label === 'string' ? label : <span>{label}</span>}
    </label>
  );
}
