import { useState } from "react";
import usePlacesAutocomplete, {
  getGeocode,
  getLatLng,
} from "use-places-autocomplete";
import { useLoadScript } from "@react-google-maps/api";
import { Input } from "./input";
import { Label } from "./label";

const libraries: "places"[] = ["places"];

interface GoogleAddressAutocompleteProps {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
  onSelectAddress?: (address: string, pincode?: string) => void;
  placeholder?: string;
  error?: string;
}

function AutocompleteInner({
  id,
  label,
  value,
  onChange,
  onSelectAddress,
  placeholder,
  error,
}: GoogleAddressAutocompleteProps) {
  const {
    ready,
    value: inputValue,
    suggestions: { status, data },
    setValue,
    clearSuggestions,
  } = usePlacesAutocomplete({
    requestOptions: {
      componentRestrictions: { country: "in" },
    },
    debounce: 300,
    defaultValue: value,
    initOnMount: true,
  });

  const [isFocused, setIsFocused] = useState(false);

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    setValue(e.target.value);
    onChange(e.target.value);
  };

  const handleSelect = async (address: string) => {
    setValue(address, false);
    onChange(address);
    clearSuggestions();
    setIsFocused(false);

    try {
      const results = await getGeocode({ address });
      let pincode = "";
      for (const component of results[0].address_components) {
        if (component.types.includes("postal_code")) {
          pincode = component.long_name;
          break;
        }
      }
      
      const { lat, lng } = await getLatLng(results[0]);
      console.log("Selected Address Coordinates: ", { lat, lng, pincode });
      
      if (onSelectAddress) {
        onSelectAddress(address, pincode);
      }
    } catch (error) {
      console.error("Error: ", error);
      if (onSelectAddress) {
        onSelectAddress(address);
      }
    }
  };

  return (
    <div className="space-y-2 relative">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={inputValue}
        onChange={handleInput}
        disabled={!ready}
        placeholder={placeholder}
        onFocus={() => setIsFocused(true)}
        onBlur={() => {
          setTimeout(() => setIsFocused(false), 200);
        }}
      />
      {status === "OK" && isFocused && (
        <ul className="absolute z-10 w-full bg-white border rounded-md shadow-md max-h-60 overflow-auto mt-1">
          {data.map(({ place_id, description }) => (
            <li
              key={place_id}
              className="p-2 hover:bg-muted cursor-pointer text-sm"
              onClick={() => handleSelect(description)}
            >
              {description}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export function GoogleAddressAutocomplete(props: GoogleAddressAutocompleteProps) {
  const { isLoaded, loadError } = useLoadScript({
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "",
    libraries,
  });

  if (loadError) {
    return (
      <div className="space-y-2">
        <Label htmlFor={props.id}>{props.label}</Label>
        <Input
          id={props.id}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          placeholder={props.placeholder}
        />
        {props.error && <p className="text-sm text-destructive">{props.error}</p>}
        <p className="text-xs text-muted-foreground">
          Map services are unavailable. Falling back to manual entry.
        </p>
      </div>
    );
  }

  if (!isLoaded) {
    return (
      <div className="space-y-2">
        <Label htmlFor={props.id}>{props.label}</Label>
        <Input id={props.id} value="Loading maps..." disabled />
      </div>
    );
  }

  return <AutocompleteInner {...props} />;
}
