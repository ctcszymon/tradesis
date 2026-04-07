type Props = {
  value: number;
  color: string;
  textColor: string;
};

export default function Badge({ value, color, textColor }: Props) {
  return (
    <span
      style={{
        background: color,
        color: textColor,
        borderRadius: 999,
        padding: "3px 8px",
        fontSize: 12,
        fontWeight: 600
      }}
    >
      {value}
    </span>
  );
}