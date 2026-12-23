import { render } from 'preact';
import { AdminApp } from './features/admin/AdminApp.js';
import './styles/admin.css';

const root = document.getElementById('admin-app');
if (root) {
  render(<AdminApp />, root);
}
