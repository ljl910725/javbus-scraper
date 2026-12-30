import React from "react";
import { ToastProvider } from "./stores/toastStore";
import { AppProvider, useApp } from "./stores/appStore";
import { AppShell } from "./components/AppShell";
import { SearchPage } from "./pages/SearchPage";
import { PushPastePage } from "./pages/PushPastePage";
import { HistoryPage } from "./pages/HistoryPage";
import { NosubPage } from "./pages/NosubPage";
import { LibraryPage } from "./pages/LibraryPage";
import { DuplicatesPage } from "./pages/DuplicatesPage";
import { CleanupPage } from "./pages/CleanupPage";
import { SettingsPage } from "./pages/SettingsPage";

function WorkspaceRouter() {
  const { route } = useApp();

  // Keep Search and Nosub mounted while switching tabs so running scans/replace jobs
  // and live search results are never lost when visiting Settings/History/Library.
  return (
    <>
      <div className={route === "search" ? "" : "hidden"}>
        <SearchPage />
      </div>
      <div className={route === "nosub" ? "" : "hidden"}>
        <NosubPage />
      </div>
      {route === "push" && <PushPastePage />}
      {route === "history" && <HistoryPage />}
      {route === "library" && <LibraryPage />}
      {route === "duplicates" && <DuplicatesPage />}
      {route === "cleanup" && <CleanupPage />}
      {route === "settings" && <SettingsPage />}
    </>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppProvider>
        <AppShell>
          <WorkspaceRouter />
        </AppShell>
      </AppProvider>
    </ToastProvider>
  );
}

export default App;
