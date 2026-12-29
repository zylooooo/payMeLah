import { Switch } from '@base-ui/react/switch'

/**
 * The app's switch (Base UI Switch): mango when on. Name it with aria-labelledby.
 * iOS proportions (51×31); the thumb stretches while pressed, like the native control.
 */
export function Toggle(props: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  'aria-labelledby'?: string
  'aria-describedby'?: string
}) {
  return (
    <Switch.Root
      {...props}
      className="group relative h-[31px] w-[51px] shrink-0 cursor-pointer rounded-full bg-hint transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus data-[checked]:bg-brand data-[checked]:inset-ring data-[checked]:inset-ring-brand-text data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
    >
      <Switch.Thumb className="block h-[27px] w-[27px] translate-x-[2px] rounded-full bg-white shadow-[0_3px_8px_rgb(0_0_0/0.15),0_1px_1px_rgb(0_0_0/0.16)] transition-[translate,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-active:w-[33px] data-[checked]:translate-x-[22px] group-active:data-[checked]:translate-x-[16px] group-data-[disabled]:w-[27px]" />
    </Switch.Root>
  )
}
