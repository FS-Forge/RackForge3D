import React from 'react';
import ReactDOM from 'react-dom/client';
import { ViewerApp } from './components/ViewerApp';
import './styles/app.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ViewerApp />
  </React.StrictMode>
);
