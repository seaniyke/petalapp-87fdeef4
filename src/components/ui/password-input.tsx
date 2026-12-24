import { useState, type ComponentProps } from "react";
import { Eye, EyeClosed } from "lucide-react";

/** A masked password field with a keyboard-accessible eyelash reveal control. */
export function PasswordInput({ style, ...props }: Omit<ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false);

  return (
    <span className="relative block">
      <input {...props} type={visible ? "text" : "password"} style={{ ...style, paddingInlineEnd: 52 }} />
      <button
        type="button"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="absolute inset-y-1 right-1 flex w-11 items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <Eye size={22} strokeWidth={1.6} aria-hidden="true" /> : <EyeClosed size={22} strokeWidth={1.6} aria-hidden="true" />}
      </button>
    </span>
  );
}