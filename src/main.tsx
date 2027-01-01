import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import App from './App';
import { FeedbackProvider } from './components/ui/feedback';
import { SettingsProvider } from './hooks/useSettings';
import { NumberingProvider } from './features/numbering/NumberingContext';
import { FiscalYearProvider } from './features/ppk/fiscalYear';
import './index.css';
import { DOC_FONT_CSS } from '@shared/docFonts';

// Font dokumen pengganti juga untuk editor (kertas A4).
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: DOC_FONT_CSS }));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <FeedbackProvider>
        <SettingsProvider>
          <NumberingProvider>
            {/* Fitur animasi ringan (bundel lebih kecil); ikut pengaturan "kurangi gerakan" di Windows/HP. */}
            <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user"><FiscalYearProvider><App /></FiscalYearProvider></MotionConfig></LazyMotion>
          </NumberingProvider>
        </SettingsProvider>
      </FeedbackProvider>
    </HashRouter>
  </React.StrictMode>
);
