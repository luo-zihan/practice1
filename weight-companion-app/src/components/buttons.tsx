import type { ButtonHTMLAttributes, ReactNode } from 'react';
import './components.css';

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  fullWidth?: boolean;
}

export function PrimaryButton({ children, className = '', ...rest }: BtnProps) {
  return <button className={`btn btn-primary ${className}`} {...rest}>{children}</button>;
}

export function SecondaryButton({ children, className = '', ...rest }: BtnProps) {
  return <button className={`btn btn-secondary ${className}`} {...rest}>{children}</button>;
}

export function DangerButton({ children, className = '', ...rest }: BtnProps) {
  return <button className={`btn btn-danger ${className}`} {...rest}>{children}</button>;
}
