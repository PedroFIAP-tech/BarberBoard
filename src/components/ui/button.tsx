import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// Botão do shadcn com o visual "Balcão da barbearia": pílula, couro na ação principal,
// contorno navalha, toque mínimo de 44 px nos tamanhos de uso normal.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-base font-semibold whitespace-nowrap transition-colors outline-none select-none active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-couro [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-couro text-toalha hover:bg-couro/90",
        outline: "border-navalha bg-toalha text-carvao hover:bg-espuma aria-expanded:bg-espuma",
        secondary: "bg-carvao text-espuma hover:bg-carvao/90",
        ghost: "text-carvao hover:bg-toalha aria-expanded:bg-toalha",
        destructive: "border-couro bg-couro-claro text-couro hover:bg-couro-claro/80",
        link: "rounded-none px-0 text-couro underline underline-offset-4",
      },
      size: {
        default: "h-11 gap-1.5 px-4",
        xs: "h-8 gap-1 px-2.5 text-sm [&_svg:not([class*='size-'])]:size-3",
        sm: "h-9 gap-1 px-3 text-sm [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-14 gap-2 px-6 text-lg",
        icon: "size-11",
        "icon-xs": "size-8 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-9",
        "icon-lg": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
