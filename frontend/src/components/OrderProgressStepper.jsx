/**
 * OrderProgressStepper
 * Visual 4-step tracker displayed on each active Guest order:
 * Queued -> Cooking -> Ready -> Delivered.
 */
import React from 'react';

const ORDER_STEPS = ['queued', 'cooking', 'ready', 'served'];
const ORDER_STEP_LABELS = {
  queued: 'Queued',
  cooking: 'Cooking',
  ready: 'Ready',
  served: 'Delivered',
};

export function OrderProgressStepper({ status }) {
  const activeStepIndex = ORDER_STEPS.indexOf(status);
  if (activeStepIndex === -1) return null;

  return (
    <div className="order-stepper" aria-label={`Order progress: ${status}`}>
      {ORDER_STEPS.map((stepKey, index) => {
        const stepClass = index < activeStepIndex ? 'done' : index === activeStepIndex ? 'active' : '';
        return (
          <div key={stepKey} className={`order-step ${stepClass}`}>
            <div className="order-step-bar" />
            <span>{ORDER_STEP_LABELS[stepKey]}</span>
          </div>
        );
      })}
    </div>
  );
}
