import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { FirebaseAuthProvider } from './firebase/AuthContext';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FirebaseAuthProvider>
      <App />
    </FirebaseAuthProvider>
  </React.StrictMode>,
);
