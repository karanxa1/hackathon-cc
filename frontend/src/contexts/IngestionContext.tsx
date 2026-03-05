import { createContext, useContext, ReactNode } from "react";
import { useIngestion as useIngestionHook } from "../hooks/useIngestion";
import type { IngestionStatus } from "../types";

export interface IngestionContextType {
  status: IngestionStatus | null;
  isPolling: boolean;
  pollingPdfName: string | null;
  error: string | null;
  startPolling: (pdfName: string) => void;
  stopPolling: () => void;
}

const IngestionContext = createContext<IngestionContextType | undefined>(undefined);

export function IngestionProvider({ children }: { children: ReactNode }) {
  const ingestionState = useIngestionHook();

  return (
    <IngestionContext.Provider value={ingestionState}>
      {children}
    </IngestionContext.Provider>
  );
}

export function useGlobalIngestion() {
  const context = useContext(IngestionContext);
  if (context === undefined) {
    throw new Error("useGlobalIngestion must be used within an IngestionProvider");
  }
  return context;
}
