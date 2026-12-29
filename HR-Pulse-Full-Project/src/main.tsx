import FourDigitYears from './FourDigitYears';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import UpdateBanner from './UpdateBanner';
import './styles.css';
import {restoreApproved} from './salaryProposals';
import {followCaliberOneTab} from './caliberOneTab';
restoreApproved();
// Inside Caliber One, a tab that is not the open one counts as a hidden page (caliberOneTab.ts).
followCaliberOneTab();
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><FourDigitYears><App /><UpdateBanner /></FourDigitYears></React.StrictMode>);
