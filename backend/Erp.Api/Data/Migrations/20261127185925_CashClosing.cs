using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class CashClosing : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ClosedById",
                table: "cash_sessions",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "CountedAmount",
                table: "cash_sessions",
                type: "numeric(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Difference",
                table: "cash_sessions",
                type: "numeric(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "ExpectedAmount",
                table: "cash_sessions",
                type: "numeric(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_cash_sessions_ClosedById",
                table: "cash_sessions",
                column: "ClosedById");

            migrationBuilder.AddCheckConstraint(
                name: "ck_cash_sessions_closing",
                table: "cash_sessions",
                sql: "(\"ClosedAt\" IS NULL AND \"ClosedById\" IS NULL\n AND \"ExpectedAmount\" IS NULL AND \"CountedAmount\" IS NULL AND \"Difference\" IS NULL)\nOR (\"ClosedAt\" IS NOT NULL AND \"ClosedById\" IS NOT NULL\n    AND \"ExpectedAmount\" IS NOT NULL AND \"CountedAmount\" IS NOT NULL AND \"Difference\" IS NOT NULL\n    AND \"CountedAmount\" >= 0 AND \"Difference\" = \"CountedAmount\" - \"ExpectedAmount\")");

            migrationBuilder.AddForeignKey(
                name: "FK_cash_sessions_erp_users_ClosedById",
                table: "cash_sessions",
                column: "ClosedById",
                principalTable: "erp_users",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM cash_sessions WHERE "ClosedAt" IS NOT NULL) THEN
                        RAISE EXCEPTION 'Restaure um backup completo para voltar uma migração com caixas fechados.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropForeignKey(
                name: "FK_cash_sessions_erp_users_ClosedById",
                table: "cash_sessions");

            migrationBuilder.DropIndex(
                name: "IX_cash_sessions_ClosedById",
                table: "cash_sessions");

            migrationBuilder.DropCheckConstraint(
                name: "ck_cash_sessions_closing",
                table: "cash_sessions");

            migrationBuilder.DropColumn(
                name: "ClosedById",
                table: "cash_sessions");

            migrationBuilder.DropColumn(
                name: "CountedAmount",
                table: "cash_sessions");

            migrationBuilder.DropColumn(
                name: "Difference",
                table: "cash_sessions");

            migrationBuilder.DropColumn(
                name: "ExpectedAmount",
                table: "cash_sessions");
        }
    }
}
