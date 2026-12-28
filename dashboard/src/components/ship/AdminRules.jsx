import ApprovedModels from './ApprovedModels.jsx';
import CompanyRules from './CompanyRules.jsx';
import SpendingLimits from './SpendingLimits.jsx';

/** What the company decides for every project: the least each has to ask, the models, and how much may be used. */
export default function AdminRules() {
  return (
    <div className="space-y-3">
      <CompanyRules />
      <ApprovedModels />
      <SpendingLimits />
    </div>
  );
}
