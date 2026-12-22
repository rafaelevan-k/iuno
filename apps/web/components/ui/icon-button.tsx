import { Icon, type IconName } from "@/components/icons";
import { Button, type ButtonProps } from "@/components/ui/button";

type IconButtonProps = Omit<ButtonProps, "asChild" | "children" | "size" | "aria-label"> & {
  icon: IconName;
  /** The accessible name; an icon alone is not announced. */
  label: string;
};

function IconButton({ icon, label, variant = "ghost", ...props }: IconButtonProps) {
  return <Button variant={variant} size="icon" aria-label={label} {...props}><Icon name={icon} /></Button>;
}

export { IconButton, type IconButtonProps };
