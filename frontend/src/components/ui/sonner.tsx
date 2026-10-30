"use client";
import { Toaster as Sonner } from "sonner";

export const Toaster = () => (
  <Sonner position="bottom-right" richColors closeButton toastOptions={{ classNames: { toast: "!rounded-xl !border !shadow-pop !font-sans" } }} />
);
