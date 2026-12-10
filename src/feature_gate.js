// Is a feature switched on for this client? Pure so it can be tested (scripts/volume_report_route.test.mjs).
// features: {key: true/false} loaded from the admin DB's client_features. If that map is empty (not seeded yet),
// fall back to the plan defaults. A feature with no key is always on.
export function featureEnabled(features, plan, planFeatures, feat) {
  if (!feat) return true;
  const f = features || {};
  if (Object.keys(f).length > 0) return f[feat] === true;
  const set = planFeatures && planFeatures[plan || "basic"];
  return set ? set.has(feat) : false;
}
