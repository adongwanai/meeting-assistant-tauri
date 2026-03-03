import { BrowserRouter, Routes, Route } from "react-router-dom";
import HomePage from "./pages/HomePage";
import MeetingsPage from "./pages/MeetingsPage";
import RecordingsPage from "./pages/RecordingsPage";
import RecordingPage from "./pages/RecordingPage";
import TranscribePage from "./pages/TranscribePage";
import DetailPage from "./pages/DetailPage";
import ActionsPage from "./pages/ActionsPage";
import TemplatesPage from "./pages/TemplatesPage";
import TagsPage from "./pages/TagsPage";
import HistoryPage from "./pages/HistoryPage";
import SearchPage from "./pages/SearchPage";
import SettingsPage from "./pages/SettingsPage";
import MainLayout from "./components/MainLayout";
import ErrorBoundary from "./components/ErrorBoundary";

function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <MainLayout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/meetings" element={<MeetingsPage />} />
            <Route path="/recordings" element={<RecordingsPage />} />
            <Route path="/recording" element={<RecordingPage />} />
            <Route path="/transcribe/:id" element={<TranscribePage />} />
            <Route path="/detail/:id" element={<DetailPage />} />
            <Route path="/actions" element={<ActionsPage />} />
            <Route path="/templates" element={<TemplatesPage />} />
            <Route path="/tags" element={<TagsPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </MainLayout>
      </ErrorBoundary>
    </BrowserRouter>
  );
}

export default App;
