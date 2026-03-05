import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import { ThemeProvider } from "./contexts/ThemeContext";
import { IngestionProvider } from "./contexts/IngestionContext";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <IngestionProvider>
          <App />
        </IngestionProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>
);
