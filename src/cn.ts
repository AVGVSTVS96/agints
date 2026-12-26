// Adapted from shadcn/ui. Copyright (c) 2023 shadcn. MIT license.
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
