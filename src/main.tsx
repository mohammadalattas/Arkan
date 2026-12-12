import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent browser translation extensions (e.g. Google Translate <font> wrappers) from causing
// React DOM reconciliation NotFoundError crashes on dynamic text nodes.
if (typeof Node === 'function' && Node.prototype) {
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if (child.parentNode !== this) {
      const parentEl = child.parentNode;
      if (
        parentEl &&
        parentEl instanceof HTMLElement &&
        parentEl.tagName === 'FONT' &&
        parentEl.parentNode === this
      ) {
        originalRemoveChild.call(parentEl, child);
        if (parentEl.childNodes.length === 0) {
          originalRemoveChild.call(this, parentEl);
        }
      }
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    newNode: T,
    referenceNode: Node | null,
  ): T {
    let targetRef: Node | null = referenceNode;
    while (targetRef && targetRef.parentNode !== this) {
      targetRef = targetRef.parentNode;
    }
    if (referenceNode && !targetRef) {
      return newNode;
    }
    return originalInsertBefore.call(this, newNode, targetRef) as T;
  };
}

createRoot(document.getElementById('root')!).render(<App />);
