import { Table } from "@mantine/core";
import { bdt } from "@/lib/api";
import { Price } from "@/lib/types";

export default function PriceBreakdown({ price }: { price: Price }) {
  const rows: [string, number, boolean?][] = [
    ["Gross", price.gross],
    ["Early bird", -price.earlyBird],
    [`Discount${price.discountCode ? ` (${price.discountCode})` : ""}`, -price.discount],
    ["Service fee", price.serviceFee],
    ["VAT", price.vat],
    ["Payable", price.payable, true],
  ];
  return (
    <Table aria-label="Price breakdown">
      <Table.Tbody>
        {rows.map(([label, value, total]) => (
          <Table.Tr key={label} fw={total ? 700 : undefined}>
            <Table.Td>{label}</Table.Td>
            <Table.Td ta="right">{value < 0 ? `− ${bdt(-value)}` : bdt(value)}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}
