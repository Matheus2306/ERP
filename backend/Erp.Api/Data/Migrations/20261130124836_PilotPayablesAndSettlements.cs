using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class PilotPayablesAndSettlements : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "card_settlements",
                columns: table => new
                {
                    SaleId = table.Column<Guid>(type: "uuid", nullable: false),
                    GrossAmount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    Fee = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    NetAmount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    AccountId = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    FinancialMovementId = table.Column<Guid>(type: "uuid", nullable: false),
                    Reference = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    SettledOn = table.Column<DateOnly>(type: "date", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_card_settlements", x => x.SaleId);
                    table.CheckConstraint("ck_card_settlements_amounts", "\"GrossAmount\" >= 0 AND \"Fee\" >= 0 AND \"NetAmount\" >= 0 AND \"NetAmount\" = \"GrossAmount\" - \"Fee\"");
                    table.ForeignKey(
                        name: "FK_card_settlements_card_receivables_SaleId",
                        column: x => x.SaleId,
                        principalTable: "card_receivables",
                        principalColumn: "SaleId",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_card_settlements_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_card_settlements_financial_accounts_AccountId",
                        column: x => x.AccountId,
                        principalTable: "financial_accounts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_card_settlements_financial_movements_FinancialMovementId",
                        column: x => x.FinancialMovementId,
                        principalTable: "financial_movements",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "payable_payments",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    PayableId = table.Column<Guid>(type: "uuid", nullable: false),
                    AccountId = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    PaidOn = table.Column<DateOnly>(type: "date", nullable: false),
                    Reference = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_payable_payments", x => x.Id);
                    table.CheckConstraint("ck_payable_payments_amount", " \"Amount\" > 0 ");
                    table.ForeignKey(
                        name: "FK_payable_payments_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_payable_payments_financial_accounts_AccountId",
                        column: x => x.AccountId,
                        principalTable: "financial_accounts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_payable_payments_payables_PayableId",
                        column: x => x.PayableId,
                        principalTable: "payables",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_card_settlements_AccountId",
                table: "card_settlements",
                column: "AccountId");

            migrationBuilder.CreateIndex(
                name: "IX_card_settlements_ActorId",
                table: "card_settlements",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_card_settlements_FinancialMovementId",
                table: "card_settlements",
                column: "FinancialMovementId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_card_settlements_SettledOn",
                table: "card_settlements",
                column: "SettledOn");

            migrationBuilder.CreateIndex(
                name: "IX_payable_payments_AccountId",
                table: "payable_payments",
                column: "AccountId");

            migrationBuilder.CreateIndex(
                name: "IX_payable_payments_ActorId",
                table: "payable_payments",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_payable_payments_PayableId",
                table: "payable_payments",
                column: "PayableId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM payable_payments) OR EXISTS (SELECT 1 FROM card_settlements) THEN
                        RAISE EXCEPTION 'Restaure um backup para voltar a versão com baixas registradas.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropTable(
                name: "card_settlements");

            migrationBuilder.DropTable(
                name: "payable_payments");
        }
    }
}
