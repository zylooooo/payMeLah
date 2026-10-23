import { Switch } from '@base-ui/react/switch'

/** The app's switch (Base UI Switch): mango when on. Name it with aria-labelledby. */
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
      className="relative h-8 w-13 shrink-0 rounded-full bg-sunken transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link data-[checked]:bg-brand data-[disabled]:opacity-50"
    >
      <Switch.Thumb className="block size-7 translate-x-0.5 rounded-full bg-white shadow transition-transform duration-200 data-[checked]:translate-x-5.5" />
    </Switch.Root>
  )
}
