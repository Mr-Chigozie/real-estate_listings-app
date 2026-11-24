import { naira } from '../format.js';

export function PriceBreakdown({ moveIn, listingType }) {
  return (
    <div className="breakdown">
      <h3>{listingType === 'sale' ? 'Full cost breakdown' : 'What you pay to move in'}</h3>
      <table>
        <tbody>
          {moveIn.items.map((item) => (
            <tr key={item.label}>
              <td>{item.label}</td>
              <td className="num">{naira(item.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td className="num">{naira(moveIn.total)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="fine">
        Every charge the advertiser disclosed is listed here. If you are asked for a fee that is not on this list, report it.
      </p>
    </div>
  );
}
