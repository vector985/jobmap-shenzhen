// The size threshold applies to the whole employer, not an individual Shenzhen office.
export function employerScope(allEmployers, allRecords) {
  const archived = new Set();
  const employers = allEmployers.filter(employer => {
    if (employer.archived) {
      for (const name of [employer.name, ...employer.aliases]) archived.add(name);
      return false;
    }
    if (!['institute', 'university'].includes(employer.type)) {
      const size = employer.size;
      if (!Number.isInteger(size?.employees) || size.employees < 1000 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(size.checked) || new URL(size.source).protocol !== 'https:') {
        throw new Error('企业缺少千人规模依据：' + employer.name);
      }
    }
    return true;
  });
  return { employers, records: allRecords.filter(job => !archived.has(job.org)) };
}
