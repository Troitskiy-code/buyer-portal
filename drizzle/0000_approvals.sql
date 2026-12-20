CREATE TABLE approvals (
  orderNumber TEXT NOT NULL,
  requestId TEXT NOT NULL,
  itemIds TEXT NOT NULL,
  totalKopecks INTEGER NOT NULL,
  approvedAt TEXT NOT NULL,
  PRIMARY KEY (orderNumber, requestId)
);
