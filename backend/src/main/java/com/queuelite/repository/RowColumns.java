package com.queuelite.repository;

import java.sql.ResultSet;
import java.sql.SQLException;

/** Inspect the actual query result, without a second query or caching schema state across an upgrade. */
final class RowColumns {
    private RowColumns() {}

    static boolean contains(ResultSet row, String column) throws SQLException {
        var metadata = row.getMetaData();
        for (int i = metadata.getColumnCount(); i > 0; i--) {
            if (column.equals(metadata.getColumnLabel(i))) return true;
        }
        return false;
    }
}
